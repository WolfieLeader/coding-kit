use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use anyhow::Context as _;
use axum::Router;
use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::routing::get;
use tokio::net::TcpListener;
use tokio::signal;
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

fn router(ready: Arc<AtomicBool>) -> Router {
    Router::new()
        .route("/readyz", get(readyz))
        .with_state(ready)
        .layer(RequestBodyLimitLayer::new(MAX_BODY_BYTES))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            REQUEST_TIMEOUT,
        ))
        // The last layer is the outermost, so it also logs the 408 and the 413 of the two above.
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

async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = signal::ctrl_c().await {
            tracing::error!(error = %err, "failed to install Ctrl+C handler");
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match signal::unix::signal(signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(err) => {
                tracing::error!(error = %err, "failed to install SIGTERM handler");
            }
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .json()
        .init();

    let addr: SocketAddr = std::env::var("BIND_ADDR")
        .unwrap_or_else(|_| "0.0.0.0:8080".to_owned())
        .parse()
        .context("invalid BIND_ADDR")?;

    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("bind {addr}"))?;

    tracing::info!(%addr, "listening");

    let ready = Arc::new(AtomicBool::new(true));

    axum::serve(listener, router(Arc::clone(&ready)))
        .with_graceful_shutdown(async move {
            shutdown_signal().await;
            drain(&ready, DRAIN_DELAY).await;
        })
        .await
        .context("serve HTTP")?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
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
}
