use std::env::VarError;
use std::io;
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use anyhow::Context as _;
use axum::Router;
use axum::extract::{DefaultBodyLimit, Request, State};
use axum::http::StatusCode;
use axum::routing::get;
use tokio::net::TcpListener;
use tokio::signal;
use tokio::sync::oneshot;
use tower_http::catch_panic::CatchPanicLayer;
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::Level;
use tracing_subscriber::EnvFilter;

const MAX_BODY_BYTES: usize = 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
/// How long `/readyz` answers 503 before the listener closes, so the load balancer sees it. The delay
/// and `REQUEST_TIMEOUT` together stay under the 30 s that Kubernetes waits before it kills a pod.
const DRAIN_DELAY: Duration = Duration::from_secs(5);

fn with_layers(app: Router, request_timeout: Duration) -> Router {
    app
        // Disable Axum's 2 MiB extractor limit so `RequestBodyLimitLayer` is the single body cap.
        .layer(DefaultBodyLimit::disable())
        .layer(RequestBodyLimitLayer::new(MAX_BODY_BYTES))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::GATEWAY_TIMEOUT,
            request_timeout,
        ))
        .layer(CatchPanicLayer::new())
        // The last layer is the outermost, so it also logs the 500, 504, and 413 of the layers above.
        .layer(
            TraceLayer::new_for_http()
                // The path alone: a query can hold a token.
                .make_span_with(|request: &Request| {
                    tracing::info_span!(
                        "request",
                        method = %request.method(),
                        path = request.uri().path(),
                    )
                })
                .on_response(DefaultOnResponse::new().level(Level::INFO)),
        )
}

fn router(ready: Arc<AtomicBool>) -> Router {
    with_layers(
        Router::new()
            .route("/readyz", get(readyz))
            .with_state(ready),
        REQUEST_TIMEOUT,
    )
}

async fn readyz(State(ready): State<Arc<AtomicBool>>) -> StatusCode {
    if ready.load(Ordering::Relaxed) {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    }
}

/// Fails `/readyz`, then keeps serving for `delay` while the load balancer takes this instance out.
async fn drain(ready: &AtomicBool, delay: Duration) {
    ready.store(false, Ordering::Relaxed);
    tracing::info!("shutdown signal received, draining active requests");
    tokio::time::sleep(delay).await;
}

/// Serves until `shutdown` ends, then lets the answers under way finish, for at most `limit`.
///
/// `TimeoutLayer` starts once a request's header is in, and `axum::serve` 0.8 sets no limit on the
/// header (<https://github.com/tokio-rs/axum/pull/3478> will). Without `limit`, one client that
/// sends half a header holds the process until Kubernetes kills it.
///
/// When `limit` elapses, `serve` drops the accept loop and returns `Ok(())` so `main` exits and
/// the Tokio runtime tears down any remaining connection tasks spawned by `axum::serve` (those
/// tasks are not cancelled by dropping the `serve` future alone).
async fn serve(
    listener: TcpListener,
    app: Router,
    shutdown: impl Future<Output = ()> + Send + 'static,
    limit: Duration,
) -> io::Result<()> {
    let (drain_done, draining) = oneshot::channel();
    let server = axum::serve(listener, app).with_graceful_shutdown(async move {
        shutdown.await;
        drain_done.send(()).ok();
    });
    let overdue = async move {
        if draining.await.is_ok() {
            tokio::time::sleep(limit).await;
        } else {
            std::future::pending::<()>().await;
        }
    };

    tokio::select! {
        result = server.into_future() => result,
        () = overdue => {
            tracing::warn!("connections still open at the time limit, closing them");
            Ok(())
        }
    }
}

async fn shutdown_signal(#[cfg(unix)] mut terminate: signal::unix::Signal) {
    let ctrl_c = async {
        if let Err(err) = signal::ctrl_c().await {
            tracing::error!(error = %err, "failed to install Ctrl+C handler");
            std::future::pending::<()>().await;
        }
    };

    #[cfg(unix)]
    let terminate = async {
        terminate.recv().await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
}

/// Builds the log filter from `RUST_LOG`, defaulting to `info` when unset or invalid.
/// Returns any parse error alongside the fallback filter so `main` can warn once initialized.
fn env_filter(value: Option<&str>) -> (EnvFilter, Option<String>) {
    match value {
        None => (EnvFilter::new("info"), None),
        Some(raw) => match EnvFilter::try_new(raw) {
            Ok(filter) => (filter, None),
            Err(err) => (EnvFilter::new("info"), Some(err.to_string())),
        },
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let (filter, filter_warning) = match std::env::var(EnvFilter::DEFAULT_ENV) {
        Ok(raw) => env_filter(Some(&raw)),
        Err(VarError::NotPresent) => env_filter(None),
        Err(VarError::NotUnicode(_)) => (
            EnvFilter::new("info"),
            Some("RUST_LOG is not valid UTF-8".to_owned()),
        ),
    };
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .json()
        .init();
    if let Some(error) = filter_warning {
        tracing::warn!(%error, "invalid RUST_LOG; falling back to info");
    }

    let addr: SocketAddr = std::env::var("BIND_ADDR")
        .unwrap_or_else(|_| "0.0.0.0:8080".to_owned())
        .parse()
        .context("invalid BIND_ADDR")?;

    #[cfg(unix)]
    let terminate = signal::unix::signal(signal::unix::SignalKind::terminate())
        .context("install SIGTERM handler")?;

    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("bind {addr}"))?;

    tracing::info!(%addr, "listening");

    let ready = Arc::new(AtomicBool::new(true));

    let app = router(Arc::clone(&ready));
    let shutdown = async move {
        #[cfg(unix)]
        shutdown_signal(terminate).await;
        #[cfg(not(unix))]
        shutdown_signal().await;
        drain(&ready, DRAIN_DELAY).await;
    };
    serve(listener, app, shutdown, REQUEST_TIMEOUT)
        .await
        .context("serve HTTP")?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use axum::body::{Body, Bytes};
    use axum::routing::post;
    use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
    use tokio::net::TcpStream;
    use tokio::time::{Instant, timeout};
    use tower::ServiceExt as _;

    use super::*;

    async fn status(ready: &Arc<AtomicBool>, request: Request) -> StatusCode {
        let response = router(Arc::clone(ready)).oneshot(request).await.unwrap();
        response.status()
    }

    fn probe() -> Request {
        Request::get("/readyz").body(Body::empty()).unwrap()
    }

    #[tokio::test]
    async fn readyz_fails_once_the_drain_starts() {
        let ready = Arc::new(AtomicBool::new(true));
        assert_eq!(status(&ready, probe()).await, StatusCode::OK);

        drain(&ready, Duration::ZERO).await;
        assert_eq!(
            status(&ready, probe()).await,
            StatusCode::SERVICE_UNAVAILABLE
        );
    }

    #[tokio::test]
    async fn refuses_a_body_over_the_limit() {
        let request = Request::get("/readyz")
            .header("content-length", MAX_BODY_BYTES + 1)
            .body(Body::empty())
            .unwrap();
        let ready = Arc::new(AtomicBool::new(true));

        assert_eq!(status(&ready, request).await, StatusCode::PAYLOAD_TOO_LARGE);
    }

    /// Sends `length` bytes in one chunk, with no `content-length`, and returns the start of the answer.
    async fn upload_chunked(length: usize) -> String {
        let app = with_layers(
            Router::new().route("/upload", post(async |body: Bytes| body.len().to_string())),
            REQUEST_TIMEOUT,
        );
        let (addr, _stop, _server) = start(app, REQUEST_TIMEOUT).await;

        let head = "POST /upload HTTP/1.1\r\nhost: a\r\ntransfer-encoding: chunked\r\n\r\n";
        let mut stream = send(addr, &format!("{head}{length:x}\r\n")).await;
        stream.write_all(&vec![b'a'; length]).await.unwrap();
        // A body over the limit has its answer before it ends.
        if length <= MAX_BODY_BYTES {
            stream.write_all(b"\r\n0\r\n\r\n").await.unwrap();
        }

        let mut answer = [0; "HTTP/1.1 200".len()];
        timeout(Duration::from_secs(5), stream.read_exact(&mut answer))
            .await
            .expect("the server waits for the rest of the body")
            .unwrap();
        String::from_utf8(answer.to_vec()).unwrap()
    }

    #[tokio::test]
    async fn refuses_a_chunked_body_over_the_limit() {
        assert_eq!(upload_chunked(MAX_BODY_BYTES).await, "HTTP/1.1 200");
        assert_eq!(upload_chunked(MAX_BODY_BYTES + 1).await, "HTTP/1.1 413");
    }

    #[tokio::test]
    async fn times_out_with_gateway_timeout() {
        let app = with_layers(
            Router::new().route(
                "/slow",
                get(async || {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                    StatusCode::OK
                }),
            ),
            Duration::from_millis(20),
        );
        let request = Request::get("/slow").body(Body::empty()).unwrap();
        let response = app.oneshot(request).await.unwrap();

        assert_eq!(response.status(), StatusCode::GATEWAY_TIMEOUT);
    }

    #[tokio::test]
    async fn catches_handler_panic_as_internal_server_error() {
        let app = with_layers(
            Router::new().route("/boom", get(async || -> StatusCode { panic!("boom") })),
            REQUEST_TIMEOUT,
        );
        let request = Request::get("/boom").body(Body::empty()).unwrap();
        let response = app.oneshot(request).await.unwrap();

        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    }

    #[test]
    fn warns_on_invalid_rust_log_syntax() {
        assert!(env_filter(None).1.is_none());
        assert!(env_filter(Some("info,service_starter=debug")).1.is_none());
        assert!(env_filter(Some("[invalid")).1.is_some());
    }

    /// Connects to `app`, whose drain takes at most `limit`. The sender starts the shutdown.
    async fn start(
        app: Router,
        limit: Duration,
    ) -> (
        SocketAddr,
        oneshot::Sender<()>,
        impl Future<Output = io::Result<()>>,
    ) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (stop, stopped) = oneshot::channel();
        let shutdown = async move { stopped.await.unwrap() };
        let server = tokio::spawn(serve(listener, app, shutdown, limit));
        (addr, stop, async move { server.await.unwrap() })
    }

    async fn send(addr: SocketAddr, text: &str) -> TcpStream {
        let mut stream = TcpStream::connect(addr).await.unwrap();
        stream.write_all(text.as_bytes()).await.unwrap();
        stream
    }

    #[tokio::test]
    async fn a_half_sent_header_does_not_hold_the_shutdown() {
        let limit = Duration::from_millis(200);
        let (addr, stop, server) = start(router(Arc::default()), limit).await;

        let _half = send(addr, "GET /readyz HTTP/1.1\r\nhost:").await;
        // The server accepts in order, so once this one has its answer it has read the half above.
        let mut whole = send(
            addr,
            "GET /readyz HTTP/1.1\r\nhost: a\r\nconnection: close\r\n\r\n",
        )
        .await;
        whole.read_to_end(&mut Vec::new()).await.unwrap();

        let start = Instant::now();
        stop.send(()).unwrap();
        timeout(Duration::from_secs(5), server)
            .await
            .expect("the shutdown never ends")
            .unwrap();
        assert!(start.elapsed() >= limit, "nothing held the drain");
    }

    #[tokio::test]
    async fn an_answer_under_way_outlives_the_signal() {
        let (entered, started) = oneshot::channel();
        let entered = Arc::new(std::sync::Mutex::new(Some(entered)));
        let app = Router::new().route(
            "/slow",
            get(async move || {
                entered.lock().unwrap().take().unwrap().send(()).unwrap();
                tokio::time::sleep(Duration::from_millis(100)).await;
                "done"
            }),
        );
        let limit = Duration::from_secs(60);
        let (addr, stop, server) = start(app, limit).await;

        let mut slow = send(addr, "GET /slow HTTP/1.1\r\nhost: a\r\n\r\n").await;
        started.await.unwrap();
        stop.send(()).unwrap();

        let mut answer = String::new();
        slow.read_to_string(&mut answer).await.unwrap();
        assert!(answer.ends_with("done"), "{answer}");
        // It stops when the last answer is out, long before the limit.
        timeout(Duration::from_secs(5), server)
            .await
            .expect("an idle server waits for the limit")
            .unwrap();
    }
}
