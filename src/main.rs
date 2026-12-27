use bridge_solver::{solve_json, MAX_INPUT_BYTES};
use std::env;
use std::fs::File;
use std::io::{self, Read};
use std::process::ExitCode;

fn run() -> Result<(), String> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if args.len() > 1 || args.first().is_some_and(|s| s == "--help" || s == "-h") {
        println!("Usage: bridge-route [SCENARIO.json|-]\nRead a single scenario from a file or stdin and print the routing report as JSON.");
        if args.len() > 1 {
            return Err("expected a single input path".into());
        }
        return Ok(());
    }
    let source: Box<dyn Read> = match args.first() {
        Some(name) if name != "-" => Box::new(File::open(name).map_err(|err| err.to_string())?),
        _ => Box::new(io::stdin()),
    };
    let mut buffer = vec![];
    source
        .take(MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut buffer)
        .map_err(|err| err.to_string())?;
    println!("{}", solve_json(&buffer)?);
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::from(2)
        }
    }
}
