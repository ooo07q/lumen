//! The Python server as a sidecar: the saved port, Python from the bundled uv, starting server.py and
//! stopping it with every process under it.

use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

const PYTHON: &str = "3.12";
const PORTS: std::ops::Range<u16> = 20000..30000; // below every system's ephemeral range

/// What the loading page shows (its say() takes the name).
#[derive(Clone, Copy, Debug)]
pub enum Show {
    Download, // first launch: Python is being downloaded
    Failed,
}

impl Show {
    pub fn name(self) -> &'static str {
        match self {
            Show::Download => "download",
            Show::Failed => "failed",
        }
    }
}

pub enum StartError {
    Stopped, // the app quit while the server was starting
    Failed(String),
}

impl From<String> for StartError {
    fn from(e: String) -> Self {
        StartError::Failed(e)
    }
}

impl From<&str> for StartError {
    fn from(e: &str) -> Self {
        StartError::Failed(e.to_string())
    }
}

/// Lumen's app data folder, the same one server.py uses: $LUMEN_APP_DIR (tests), else <data dir>/Lumen.
/// Like server.py, it takes over the folder of the app's earlier name, before the shell writes anything there.
pub fn app_dir(data_dir: &Path) -> PathBuf {
    if let Some(d) = std::env::var_os("LUMEN_APP_DIR") {
        return PathBuf::from(d);
    }
    let (d, old) = (data_dir.join("Lumen"), data_dir.join("NotesApp"));
    if !d.exists() && old.is_dir() {
        let _ = fs::rename(&old, &d);
    }
    d
}

fn log_file(data: &Path) -> Result<File, String> {
    OpenOptions::new().create(true).append(true).open(data.join("desktop.log")).map_err(|e| format!("log: {e}"))
}

pub fn log(data: &Path, line: &str) {
    if let Ok(mut f) = log_file(data) {
        let _ = writeln!(f, "{line}");
    }
}

#[derive(Default)]
pub struct Server {
    child: Mutex<Option<Child>>,
    stopping: AtomicBool,
    logdir: Mutex<Option<PathBuf>>, // the app data folder, once start() knows it: stop() says what it did there
}

impl Server {
    /// Starts the server and returns the link that opens the page (with its access key).
    pub fn start(&self, res: &Path, data: &Path, show: impl Fn(Show)) -> Result<String, StartError> {
        fs::create_dir_all(data).map_err(|e| format!("app data folder: {e}"))?;
        *self.logdir.lock().unwrap() = Some(data.to_path_buf());
        let port = saved_port(data)?;
        if TcpListener::bind(("127.0.0.1", port)).is_err() {
            return Err(format!("port {port} is busy").into());
        }
        let python = match self.find_python(data) {
            Some(p) => p,
            None => {
                show(Show::Download);
                self.run(uv(data).args(["python", "install", PYTHON]), data)?;
                self.find_python(data).ok_or("Python is missing after uv installed it")?
            }
        };
        let mut cmd = Command::new(&python);
        cmd.arg(res.join("server.py")).args(["--port", &port.to_string()]).current_dir(res)
            .env("PYTHONDONTWRITEBYTECODE", "1").env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(log_file(data)?);
        if cfg!(windows) {
            // UTF-8 pipes and files, not the code page (lines() below stops at bytes that aren't UTF-8)
            cmd.env("PYTHONUTF8", "1");
        }
        own_group(&mut cmd);
        let mut child = cmd.spawn().map_err(|e| format!("starting server.py: {e}"))?;
        let out = child.stdout.take().unwrap();
        self.keep(child)?;

        let (tx, rx) = mpsc::channel();
        let logdir = data.to_path_buf();
        std::thread::spawn(move || {                     // reads every line, so the pipe never fills
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(url) = line.strip_prefix("Lumen on ") {
                    let _ = tx.send(url.trim().to_string());
                }
                log(&logdir, &line);
            }
        });
        let Ok(url) = rx.recv_timeout(Duration::from_secs(60)) else {
            self.stop();
            return Err("server.py did not start (see desktop.log)".into());
        };
        if !url.starts_with(&format!("http://127.0.0.1:{port}/")) {
            self.stop();
            return Err(format!("server.py answered on {url}, not the saved port {port}").into());
        }
        Ok(url)
    }

    fn find_python(&self, data: &Path) -> Option<PathBuf> {
        let out = uv(data).args(["python", "find", PYTHON]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
        let p = PathBuf::from(String::from_utf8_lossy(&out.stdout).trim());
        (out.status.success() && p.is_file()).then_some(p)
    }

    /// Runs a command to the end, stoppable by stop() meanwhile.
    fn run(&self, cmd: &mut Command, data: &Path) -> Result<(), StartError> {
        let logf = log_file(data)?;
        own_group(cmd);
        let child = cmd.stdin(Stdio::null()).stdout(logf.try_clone().map_err(|e| e.to_string())?).stderr(logf)
            .spawn().map_err(|e| format!("uv: {e}"))?;
        self.keep(child)?;
        loop {
            let mut slot = self.child.lock().unwrap();
            match slot.as_mut().map(|c| c.try_wait()) {
                None => return Err(StartError::Stopped),
                Some(Ok(Some(st))) => {
                    *slot = None;
                    return if st.success() { Ok(()) } else { Err(format!("uv failed: {st}").into()) };
                }
                Some(Ok(None)) => {}
                Some(Err(e)) => return Err(e.to_string().into()),
            }
            drop(slot);
            std::thread::sleep(Duration::from_millis(200));
        }
    }

    fn keep(&self, child: Child) -> Result<(), StartError> {
        *self.child.lock().unwrap() = Some(child);
        if self.stopping.load(Ordering::SeqCst) {        // the app quit while this was starting
            self.stop();
            return Err(StartError::Stopped);
        }
        Ok(())
    }

    /// Stops the running process and every process under it. Safe to call more than once.
    pub fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        let Some(mut child) = self.child.lock().unwrap().take() else { return };
        let pid = child.id();
        let how = kill_tree(&mut child);
        if let Some(d) = self.logdir.lock().unwrap().as_ref() {
            log(d, &format!("shell: stopped process {pid} and those under it ({how})"));
        }
    }
}

fn uv(data: &Path) -> Command {
    let exe = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_default();
    let mut c = Command::new(exe.join(if cfg!(windows) { "uv.exe" } else { "uv" }));
    c.env("UV_PYTHON_INSTALL_DIR", data.join("python"))
        .env("UV_CACHE_DIR", data.join("uv-cache"))
        .env("UV_PYTHON_PREFERENCE", "only-managed")
        .env("UV_PYTHON_INSTALL_BIN", "0") // nothing outside the app data folder: no python3.x in ~/.local/bin
        .env("UV_PYTHON_INSTALL_REGISTRY", "0") // and no Windows registry entry
        .env("UV_NO_CONFIG", "1")
        .env("UV_NO_PROGRESS", "1");
    c
}

/// The port chosen at first launch and saved in the app data folder; the page's settings live per origin.
fn saved_port(data: &Path) -> Result<u16, String> {
    let f = data.join("port");
    if let Some(p) = fs::read_to_string(&f).ok().and_then(|s| s.trim().parse().ok()) {
        return Ok(p);
    }
    // A free port picked at random, so two machines' Lumens (or a second data folder) rarely start on the same one:
    // the clock's nanoseconds scrambled by Knuth's multiplicative hash, then stepped by a prime on each retry.
    let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
    let n = PORTS.len() as u32;
    let port = (0..200u32)
        .map(|i| PORTS.start + (seed.wrapping_mul(2654435761).wrapping_add(i * 7919) % n) as u16)
        .find(|p| TcpListener::bind(("127.0.0.1", *p)).is_ok())
        .ok_or("no free port")?;
    fs::write(&f, port.to_string()).map_err(|e| format!("saving the port: {e}"))?;
    Ok(port)
}

#[cfg(unix)]
fn own_group(cmd: &mut Command) {
    use std::os::unix::process::CommandExt;
    cmd.process_group(0);
}

#[cfg(windows)]
fn own_group(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
}

/// SIGTERM first, so server.py stops its own jobs; then SIGKILL its group and whatever is left of the tree seen
/// before, but only a pid that still runs the same command (a pid freed meanwhile may belong to someone else now).
#[cfg(unix)]
fn kill_tree(child: &mut Child) -> String {
    let pid = child.id() as i32;
    let tree = descendants(pid);
    unsafe { libc::kill(pid, libc::SIGTERM) };
    let end = Instant::now() + Duration::from_secs(4);
    while Instant::now() < end && matches!(child.try_wait(), Ok(None)) {
        std::thread::sleep(Duration::from_millis(100));
    }
    unsafe { libc::killpg(pid, libc::SIGKILL) };
    let now = processes();
    for (p, _, command) in &tree {
        if now.iter().any(|(q, _, c)| q == p && c == command) {
            unsafe { libc::kill(*p, libc::SIGKILL) };
        }
    }
    let _ = child.kill();
    let _ = child.wait();
    "SIGTERM, then SIGKILL".into()
}

/// Every process as (pid, parent pid, command line), from ps.
#[cfg(unix)]
fn processes() -> Vec<(i32, i32, String)> {
    let out = Command::new("ps").args(["-A", "-o", "pid=", "-o", "ppid=", "-o", "command="]).output();
    let text = out.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    text.lines().filter_map(|l| {
        let mut it = l.split_whitespace();
        let pid = it.next()?.parse().ok()?;
        let ppid = it.next()?.parse().ok()?;
        Some((pid, ppid, it.collect::<Vec<_>>().join(" ")))
    }).collect()
}

#[cfg(unix)]
fn descendants(pid: i32) -> Vec<(i32, i32, String)> {
    let all = processes();
    let (mut found, mut todo) = (Vec::new(), vec![pid]);
    while let Some(p) = todo.pop() {
        for row in all.iter().filter(|r| r.1 == p) {
            todo.push(row.0);
            found.push(row.clone());
        }
    }
    found
}

#[cfg(windows)]
fn kill_tree(child: &mut Child) -> String {
    let mut cmd = Command::new("taskkill");
    cmd.args(["/T", "/F", "/PID", &child.id().to_string()]);
    own_group(&mut cmd); // no console window flashing up
    let how = match cmd.output() {
        Ok(o) => format!("taskkill {}: {} {}", o.status, String::from_utf8_lossy(&o.stdout).trim(),
                         String::from_utf8_lossy(&o.stderr).trim()),
        Err(e) => format!("taskkill did not run: {e}"),
    };
    let _ = child.kill();
    let _ = child.wait();
    how
}
