//! The quality picker's probe: a page probed a moment ago answers from memory, and two requests
//! for the same page while it is being probed run yt-dlp once. The qualities follow the settings
//! at the time of asking, also from memory (#152).

use std::path::{Path, PathBuf};

use prism_core::manager::{Core, CoreOptions};

/// A stand-in yt-dlp that appends a line to `runs.txt` for every probe (not `--version`), takes
/// ~1 s, and prints a probe result.
fn fake_ytdlp(dir: &Path, fixture: &str) -> PathBuf {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../prism-video/tests/fixtures")
        .join(fixture);
    let json: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap();
    std::fs::write(dir.join("probe.json"), json.to_string()).unwrap();
    #[cfg(windows)]
    {
        let exe = dir.join("yt-dlp.cmd");
        std::fs::write(
            &exe,
            "@echo off\r\n\
             if \"%1\"==\"--version\" (echo 2026.10.10& exit /b 0)\r\n\
             echo run>>\"%~dp0runs.txt\"\r\n\
             ping -n 2 127.0.0.1 >nul\r\n\
             type \"%~dp0probe.json\"\r\n",
        )
        .unwrap();
        exe
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let exe = dir.join("yt-dlp");
        std::fs::write(
            &exe,
            "#!/bin/sh\n[ \"$1\" = --version ] && echo 2026.10.10 && exit 0\nd=$(dirname \"$0\")\necho run >> \"$d/runs.txt\"\nsleep 1\ncat \"$d/probe.json\"\n",
        )
        .unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        exe
    }
}

fn runs(dir: &Path) -> usize {
    std::fs::read_to_string(dir.join("runs.txt"))
        .map(|t| t.lines().count())
        .unwrap_or(0)
}

/// A core whose yt-dlp is the stand-in printing `fixture`, with video tools that need no install.
async fn core_with(tmp: &Path, fixture: &str) -> (Core, PathBuf) {
    let bin = tmp.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let ytdlp = fake_ytdlp(&bin, fixture);
    let data = tmp.join("data");
    // A managed deno and ffmpeg so the probe doesn't go and install the video tools.
    let tools = data.join("tools");
    std::fs::create_dir_all(&tools).unwrap();
    for tool in ["deno", "ffmpeg", "ffprobe"] {
        std::fs::write(
            tools.join(format!("{tool}{}", std::env::consts::EXE_SUFFIX)),
            b"",
        )
        .unwrap();
    }
    let core = Core::start(CoreOptions {
        data_dir: data,
        ipc: false,
        clipboard: false,
    })
    .await
    .unwrap();
    core.update_settings(&serde_json::json!({"video": {"ytdlpPath": ytdlp, "autoUpdate": false}}))
        .unwrap();
    (core, bin)
}

#[tokio::test]
async fn probe_is_shared_while_running_and_reused_afterwards() {
    let tmp = tempfile::tempdir().unwrap();
    let (core, bin) = core_with(tmp.path(), "generic_direct.json").await;

    let url = "https://example.com/watch/1";
    let (a, b) = tokio::join!(
        core.probe_video(url, Default::default()),
        core.probe_video(url, Default::default())
    );
    let (a, b) = (a.unwrap(), b.unwrap());
    assert_eq!(a, b);
    assert_eq!(a["title"], "Big_Buck_Bunny_360_10s_1MB", "{a}");
    assert_eq!(runs(&bin), 1, "two requests at once ran yt-dlp once");

    let t = std::time::Instant::now();
    core.probe_video(url, Default::default()).await.unwrap();
    assert!(
        t.elapsed() < std::time::Duration::from_millis(500),
        "{:?}",
        t.elapsed()
    );
    assert_eq!(runs(&bin), 1, "a recent probe answers from memory");

    core.probe_video("https://example.com/watch/2", Default::default())
        .await
        .unwrap();
    assert_eq!(runs(&bin), 2, "another page is probed");
}

#[tokio::test]
async fn a_probe_from_memory_follows_the_codec_and_container_picked_since() {
    let tmp = tempfile::tempdir().unwrap();
    let (core, bin) = core_with(tmp.path(), "youtube_bbb.json").await;
    let url = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";
    let label_1080 = |p: &serde_json::Value| {
        p["choices"]
            .as_array()
            .and_then(|c| c.iter().find(|c| c["id"] == "v1080p60"))
            .map(|c| c["label"].as_str().unwrap_or_default().to_string())
            .unwrap_or_default()
    };
    let p = core.probe_video(url, Default::default()).await.unwrap();
    assert_eq!(label_1080(&p), "1080p60 · H.264");

    core.update_settings(&serde_json::json!({"video": {"preferredCodec": "av1"}}))
        .unwrap();
    let p = core.probe_video(url, Default::default()).await.unwrap();
    assert_eq!(label_1080(&p), "1080p60 · AV1", "the codec picked since");

    core.update_settings(
        &serde_json::json!({"video": {"preferredCodec": "", "container": "webm"}}),
    )
    .unwrap();
    let p = core.probe_video(url, Default::default()).await.unwrap();
    assert_eq!(
        label_1080(&p),
        "1080p60 · VP9",
        "the container picked since"
    );
    assert_eq!(runs(&bin), 1, "all from memory");
}

// A real range server and native download workers. Only the extractor is a fixture.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn video_resume_preserves_ranges_and_refreshes_only_on_expiry() {
    use std::{io::{Read,Write},net::TcpListener,sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::Duration};
    use prism_core::manager::VideoDecision;
    let tmp = tempfile::tempdir().unwrap();
    let (mut core, bin) = core_with(tmp.path(), "generic_direct.json").await;
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/video.mp4", listener.local_addr().unwrap());
    let ranges = Arc::new(Mutex::new(Vec::<u64>::new()));
    let invalid = Arc::new(AtomicBool::new(false));
    let _serve = {
        let ranges = ranges.clone();
        let invalid = invalid.clone();
        std::thread::spawn(move || {
            listener.set_nonblocking(true).unwrap();
            let begin = std::time::Instant::now();
            while Arc::strong_count(&invalid) > 1 && begin.elapsed() < Duration::from_secs(100) {
                let Ok((mut s,_)) = listener.accept() else {
                    std::thread::sleep(Duration::from_millis(5));
                    continue;
                };
                let ranges = ranges.clone();
                let invalid = invalid.clone();
                std::thread::spawn(move || {
                    let mut buf = [0;16384];
                    let n = s.read(&mut buf).unwrap_or_default();
                    let text = String::from_utf8_lossy(&buf[..n]).to_lowercase();
                    if invalid.load(Ordering::SeqCst) && text.contains("video.mp4?old") {
                        let _ = s.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                        return;
                    }
                    let total = 64*1024*1024u64;
                    let range = text.lines().find_map(|line| line.strip_prefix("range: bytes="));
                    let (a,b) = range.unwrap_or("0-").split_once('-').unwrap();
                    let start = a.parse::<u64>().unwrap();
                    let end = b.parse::<u64>().unwrap_or(total-1).min(total-1);
                    ranges.lock().unwrap().push(start);
                    let status = if range.is_some() { "206 Partial Content" } else { "200 OK" };
                    let mut left = end-start+1;
                    let _ = write!(s,"HTTP/1.1 {status}\r\nAccept-Ranges: bytes\r\nContent-Length: {left}\r\nContent-Range: bytes {start}-{end}/{total}\r\nETag: \"stable-1\"\r\nContent-Type: video/mp4\r\nConnection: close\r\n\r\n");
                    while left>0 {
                        let n = left.min(16384);
                        if s.write_all(&[7u8;16384][..n as usize]).is_err() { break; }
                        left -= n;
                        std::thread::sleep(Duration::from_millis(15));
                    }
                });
            }
        })
    };
    let fixture = bin.join("probe.json");
    let mut info: serde_json::Value = serde_json::from_slice(&std::fs::read(&fixture).unwrap()).unwrap();
    info["formats"][0]["url"] = format!("{url}?old").into();
    info["formats"][0]["protocol"] = "http".into();
    info["formats"][0]["filesize"] = (64*1024*1024).into();
    info["formats"][0]["vcodec"] = "avc1".into();
    info["formats"][0]["acodec"] = "aac".into();
    info["formats"][0]["height"] = 360.into();
    std::fs::write(&fixture,info.to_string()).unwrap();
    let page = "https://example.org/watch/123";
    let probe = core.probe_video(page,Default::default()).await.unwrap();
    let choice = probe["choices"][0].clone();
    assert!(!choice.is_null(),"{probe}");
    let item = core.confirm_video(VideoDecision {
        page_url: page.into(), choice, save_dir: Some(tmp.path().join("out")),
        title: Some("Resume test".into()), ..Default::default()
    }).unwrap().remove(0);
    let ids = [item.id.clone()];
    core.start_items(&ids);
    let mut before = 0u64;
    for round in 0..4 {
        if round == 1 {
            // Leave no in-memory probe. Continue using only persisted data.
            core.shutdown().await;
            drop(core);
            core = Core::start(CoreOptions { data_dir: tmp.path().join("data"), ipc: false, clipboard: false }).await.unwrap();
        }
        if round == 3 {
            // Recreate the 5.1.0 layout where a completed thumbnail has already
            // been renamed, and only an in-progress video stream remains.
            core.shutdown().await;
            let mut row = core.item(&item.id).unwrap();
            drop(core);
            let mut streams = row.resume.take().unwrap()["streams"].clone();
            let mut thumbnail = streams.as_object().unwrap().values().next().unwrap().clone();
            let file = std::path::PathBuf::from(thumbnail["final_path"].as_str().unwrap());
            let stem = file.file_name().unwrap().to_str().unwrap().rsplit_once(".f").unwrap().0;
            let name = format!("{stem}.thumb.jpg");
            let path = file.with_file_name(&name);
            std::fs::write(&path, [1_u8; 512]).unwrap();
            thumbnail["final_path"] = serde_json::json!(path);
            thumbnail["part_path"] = serde_json::json!(file.with_file_name(format!("{name}.prismpart")));
            thumbnail["total_size"] = 512.into();
            thumbnail["segments"] = serde_json::json!([{"start":0,"pos":512,"end":512}]);
            streams[&name] = thumbnail;
            row.resume = Some(serde_json::json!({"streams":streams}));
            row.request.as_mut().unwrap()["options"] = serde_json::json!({"embedThumbnail":true});
            info["thumbnail"] = format!("http://{}/thumbnail.jpg",url.split('/').nth(2).unwrap()).into();
            std::fs::write(&fixture,info.to_string()).unwrap();
            prism_core::db::Db::open(&tmp.path().join("data/prism.db")).unwrap().upsert_download(&row).unwrap();
            core = Core::start(CoreOptions { data_dir: tmp.path().join("data"), ipc: false, clipboard: false }).await.unwrap();
        }
        if round == 2 {
            info["formats"][0]["url"] = format!("{url}?fresh").into();
            std::fs::write(&fixture,info.to_string()).unwrap();
            invalid.store(true,Ordering::SeqCst);
        }
        if round > 0 {
            ranges.lock().unwrap().clear();
            core.start_items(&ids);
        }
        for _ in 0..160 {
            let row = core.item(&item.id).unwrap();
            if row.downloaded > before + 100_000 { break; }
            assert!(row.error.is_none(),"{:?}",row.error);
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        core.pause_items(&ids);
        for _ in 0..80 {
            if format!("{:?}",core.item(&item.id).unwrap().status)=="Paused" {break;}
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        let row = core.item(&item.id).unwrap();
        assert_eq!(format!("{:?}",row.status),"Paused","{:?}",row.error);
        let resume = row.resume.unwrap();
        let streams = resume["streams"].as_object().unwrap();
        let state = streams.values().next().expect("Expected a real native stream checkpoint");
        let bytes:u64=state["segments"].as_array().unwrap().iter().map(|s| s["pos"].as_u64().unwrap()-s["start"].as_u64().unwrap()).sum();
        let requested = ranges.lock().unwrap().clone();
        eprintln!("Round {round}, saved {bytes} bytes, requests {requested:?}, extractor runs {}",runs(&bin));
        assert!(bytes>before);
        assert_eq!(runs(&bin),[1,1,2,3][round]);
        if round == 3 {
            assert!(resume["finished"].as_object().unwrap().values().any(|s| s.as_u64() == Some(512)));
        }
        if round>0 {assert!(!requested.is_empty() && !requested.contains(&0));}
        before=bytes;
    }
    core.shutdown().await;

}

