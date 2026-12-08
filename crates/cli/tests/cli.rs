use std::io::{Read, Write};
use std::net::TcpListener;
use std::process::{Command, Stdio};
use std::thread;

fn mock_relay(status: &str, reply: &'static str) -> (String, thread::JoinHandle<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let status = status.to_string();
    let handle = thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buf = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            let n = stream.read(&mut chunk).unwrap();
            buf.extend_from_slice(&chunk[..n]);
            let text = String::from_utf8_lossy(&buf).to_string();
            if let Some(split) = text.find("\r\n\r\n") {
                let length = text[..split]
                    .lines()
                    .find_map(|l| {
                        l.to_ascii_lowercase()
                            .strip_prefix("content-length:")
                            .map(|v| v.trim().parse::<usize>().unwrap())
                    })
                    .unwrap_or(0);
                if buf.len() >= split + 4 + length {
                    break;
                }
            }
        }
        write!(
            stream,
            "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{reply}",
            reply.len()
        )
        .unwrap();
        String::from_utf8_lossy(&buf).to_string()
    });
    (url, handle)
}

fn bin() -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_evo-pet"));
    cmd.env("XDG_CONFIG_HOME", "/nonexistent-evo-pet-config")
        .env_remove("EVO_PET_CONFIG");
    cmd.env_remove("EVO_PET_URL").env_remove("EVO_PET_TOKEN");
    cmd
}

#[test]
fn push_posts_a_decide_note_with_the_token() {
    let (url, request) = mock_relay("201 Created", r#"{"key":"k1"}"#);
    let out = bin()
        .args([
            "--url", &url, "--token", "evp_c_x", "push", "--kind", "decide", "--title", "Ship?",
            "--key", "k1",
        ])
        .args([
            "--option",
            "yes=Yes",
            "--option",
            "no=No",
            "--recommended",
            "yes",
            "--urgent",
        ])
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let request = request.join().unwrap();
    assert!(request.starts_with("POST /v1/notes "));
    assert!(request
        .to_ascii_lowercase()
        .contains("authorization: bearer evp_c_x"));
    let body: serde_json::Value =
        serde_json::from_str(request.split("\r\n\r\n").nth(1).unwrap()).unwrap();
    assert_eq!(body["kind"], "decide");
    assert_eq!(body["key"], "k1");
    assert_eq!(body["urgent"], true);
    assert_eq!(body["options"][1]["label"], "No");
    assert!(String::from_utf8_lossy(&out.stderr).contains("created k1"));
}

#[test]
fn push_reads_the_token_and_url_from_the_environment_and_reports_an_update() {
    let (url, request) = mock_relay("200 OK", r#"{"key":"k2"}"#);
    let out = bin()
        .env("EVO_PET_URL", &url)
        .env("EVO_PET_TOKEN", "evp_s_y")
        .args([
            "push",
            "--kind",
            "step",
            "--title",
            "Build",
            "--key",
            "k2",
            "--step",
            "a=Compile=running",
        ])
        .output()
        .unwrap();
    assert!(out.status.success());
    assert!(request
        .join()
        .unwrap()
        .to_ascii_lowercase()
        .contains("bearer evp_s_y"));
    assert!(String::from_utf8_lossy(&out.stderr).contains("updated k2"));
}

#[test]
fn a_relay_error_fails_the_command() {
    let (url, _request) = mock_relay(
        "422 Unprocessable Entity",
        r#"{"error":"invalid","message":"bad note"}"#,
    );
    let out = bin()
        .args(["--url", &url, "--token", "t", "push", "--title", "x"])
        .output()
        .unwrap();
    assert!(!out.status.success());
    assert!(String::from_utf8_lossy(&out.stderr).contains("bad note"));
}

#[test]
fn push_without_a_token_says_where_to_put_it() {
    let out = bin()
        .args(["--url", "http://127.0.0.1:1", "push", "--title", "x"])
        .output()
        .unwrap();
    assert!(!out.status.success());
    assert!(String::from_utf8_lossy(&out.stderr).contains("EVO_PET_TOKEN"));
}

#[test]
fn mcp_lists_both_tools_and_pushes_a_note() {
    let (url, request) = mock_relay("201 Created", r#"{"key":"m1"}"#);
    let mut child = bin()
        .args(["--url", &url, "--token", "t", "mcp"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    writeln!(stdin, r#"{{"jsonrpc":"2.0","id":1,"method":"initialize","params":{{"protocolVersion":"2025-03-26"}}}}"#).unwrap();
    writeln!(
        stdin,
        r#"{{"jsonrpc":"2.0","method":"notifications/initialized"}}"#
    )
    .unwrap();
    writeln!(stdin, r#"{{"jsonrpc":"2.0","id":2,"method":"tools/list"}}"#).unwrap();
    writeln!(
        stdin,
        r#"{{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{{"name":"push_note","arguments":{{"kind":"fyi","title":"hi","key":"m1"}}}}}}"#
    )
    .unwrap();
    drop(stdin);
    let out = child.wait_with_output().unwrap();
    let lines: Vec<serde_json::Value> = String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(lines.len(), 3);
    assert_eq!(lines[0]["result"]["protocolVersion"], "2025-03-26");
    let names: Vec<_> = lines[1]["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["push_note", "list_notes"]);
    assert_eq!(lines[2]["result"]["isError"], false);
    assert!(request.join().unwrap().contains(r#""key":"m1""#));
}
