pub fn run_cli(code: i32) {
    println!("starting check");
    eprintln!("status: {code}");
    if code != 0 {
        std::process::exit(code);
    }
}
