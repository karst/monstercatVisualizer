"""Makes embed.gif (Discord and others) and embed.mp4 (Telegram) from source.html. Needs playwright, Chrome and ffmpeg."""
import base64, pathlib, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright

here = pathlib.Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
    browser = p.chromium.launch(executable_path=sys.argv[1] if len(sys.argv) > 1 else None, args=["--no-sandbox", "--allow-file-access-from-files"])
    page = browser.new_page()
    page.goto((here / "source.html").as_uri())
    page.evaluate("ready")
    for i in range(page.evaluate("FRAMES")):
        data = page.evaluate("i => { frame(i); return c.toDataURL('image/png') }", i)
        pathlib.Path(folder, f"{i:03}.png").write_bytes(base64.b64decode(data.split(",")[1]))
    browser.close()
    frames = ["ffmpeg", "-v", "error", "-y", "-framerate", "25"]
    size = "scale=480:360:flags=neighbor"
    subprocess.run([*frames, "-i", f"{folder}/%03d.png", "-filter_complex",
                    f"{size},split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none", "-loop", "0", here / "embed.gif"], check=True)
    subprocess.run([*frames, "-stream_loop", "2", "-i", f"{folder}/%03d.png", "-vf", f"{size},format=yuv420p",
                    "-c:v", "libx264", "-crf", "23", "-preset", "slow", "-movflags", "+faststart", "-an", here / "embed.mp4"], check=True)
