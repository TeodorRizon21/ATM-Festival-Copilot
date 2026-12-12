"""On-screen text in the app's look: Anton/Inter, white with one neon-green accent word, soft shadow, rendered to PNG
with Pillow (exact kerning, two colours on one line), then animated by ffmpeg: pop-in (ease-out scale), a green bar
that wipes open under the text, and a quick fade at the end of the shot. Colours mirror app/src/lib/theme.ts."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from common import ASSETS, FPS

WHITE = (255, 255, 255, 255)
DIM = (255, 255, 255, 178)       # C.dim
ACCENT = (57, 255, 136, 255)     # C.accent #39FF88
AI = (226, 76, 248, 255)         # C.ai #E24CF8: anything the AI did
SHADOW = (0, 0, 0, 150)
PAD = 40                         # room for the shadow blur


def text_png(parts: list[tuple[str, tuple]], dst: Path, font: str = "Anton-Regular.ttf", size: int = 150,
             max_w: int = 960, tracking: int = 2) -> tuple[int, int]:
    """Draws `parts` (text, colour) side by side on a transparent PNG with a drop shadow; shrinks to fit max_w."""
    while True:
        f = ImageFont.truetype(str(ASSETS / font), size)
        widths = [f.getlength(t) + tracking * max(len(t) - 1, 0) for t, _ in parts]
        if sum(widths) <= max_w or size <= 40:
            break
        size -= 6
    asc, desc = f.getmetrics()
    w, h = int(sum(widths)) + 2 * PAD, asc + desc + 2 * PAD
    glyphs = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(glyphs)
    x = PAD
    for (t, colour), tw in zip(parts, widths):
        cx = x
        for ch in t:
            d.text((cx, PAD), ch, font=f, fill=colour)
            cx += f.getlength(ch) + tracking
        x += tw
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow.paste(SHADOW, (0, 0), glyphs.split()[3])
    shadow = shadow.filter(ImageFilter.GaussianBlur(9))
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.alpha_composite(shadow, (0, 8))
    out.alpha_composite(glyphs)
    out.save(dst)
    return w, h


def bar_png(dst: Path, w: int, h: int = 10, colour=ACCENT) -> None:
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(img).rounded_rectangle((0, 0, w - 1, h - 1), radius=h // 2, fill=colour)
    img.save(dst)


def accent_parts(text: str, accent: str | None = None) -> list[tuple[str, tuple]]:
    """White text with one green accent: the given word, or the last word ("SUMMER '26" -> '26 in green)."""
    text = text.upper()
    accent = (accent or text.split()[-1]).upper()
    i = text.rfind(accent)
    if i < 0 or accent == text:
        return [(text, ACCENT if accent == text else WHITE)]
    return [p for p in ((text[:i], WHITE), (accent, ACCENT), (text[i + len(accent):], WHITE)) if p[0]]


def ease_out(t0: float, dur: float) -> str:
    """ffmpeg expression: 1 -> 0 with cubic ease-out from t0 over dur seconds (0 before t0 counts as 1)."""
    return f"pow(1-min(max(t-{t0},0)/{dur},1),3)"


def title_overlay(seg_dir: Path, idx: int, text: str, accent: str | None, frames: int, first_input: int,
                  y_center: float = 0.40) -> tuple[list[str], str]:
    """Inputs + filter chain that overlays an animated title on [vb] and outputs [vt]. Returns (ffmpeg input args, graph)."""
    dur = frames / FPS
    tp, bp = seg_dir / f"{idx:02d}_text.png", seg_dir / f"{idx:02d}_bar.png"
    tw, th = text_png(accent_parts(text, accent), tp)
    bar_w = int((tw - 2 * PAD) * 0.55)
    bar_png(bp, bar_w)
    out = max(dur - 0.16, 0.3)
    inputs = ["-loop", "1", "-framerate", str(FPS), "-t", f"{dur + 0.5:.3f}", "-i", str(tp),
              "-loop", "1", "-framerate", str(FPS), "-t", f"{dur + 0.5:.3f}", "-i", str(bp)]
    a, b = first_input, first_input + 1
    yc = f"H*{y_center}"
    graph = (
        # pop-in: starts 25% bigger and settles in 0.22 s; fades in over 4 frames and out over the last 5
        # (fades before the animated scale: fade can't follow a frame that changes size)
        f"[{a}:v]format=rgba,fade=t=in:st=0:d=0.13:alpha=1,fade=t=out:st={out:.3f}:d=0.16:alpha=1,"
        f"scale=w='trunc(iw*(1+0.25*{ease_out(0, 0.22)})/2)*2':h=-2:eval=frame[tx];"
        # green bar wipes open from the centre, just after the text lands
        f"[{b}:v]format=rgba,fade=t=out:st={out:.3f}:d=0.16:alpha=1,"
        f"scale=w='max(2,trunc(iw*(1-{ease_out(0.08, 0.25)})))':h=ih:eval=frame[br];"
        f"[vb][tx]overlay=x=(W-w)/2:y={yc}-h/2:eval=frame[vx];"
        f"[vx][br]overlay=x=(W-w)/2:y={yc}+{th // 2 - PAD + 18}:eval=frame[vt]"
    )
    return inputs, graph


def end_card_graph(seg_dir: Path, title: str, line: str | None, frames: int, w: int, h: int, logo: Path) -> tuple[list[str], str]:
    """Black card: logo pops in, the hashtag slides up in green, then an optional small line under it."""
    dur = frames / FPS
    tp, lp = seg_dir / "end_title.png", seg_dir / "end_line.png"
    text_png([(title.upper(), ACCENT)], tp, size=96)
    loop = ["-loop", "1", "-framerate", str(FPS), "-t", f"{dur + 0.5:.3f}"]
    inputs = loop + ["-i", str(logo)] + loop + ["-i", str(tp)]
    graph = (
        f"color=c=0x050505:s={w}x{h}:r={FPS}:d={dur:.3f}[bg];"
        f"[0:v]format=rgba,fade=t=in:st=0:d=0.2:alpha=1,"
        f"scale=w='trunc(520*(1-0.18*{ease_out(0, 0.35)})/2)*2':h=-2:eval=frame[logo];"
        f"[1:v]format=rgba,fade=t=in:st=0.2:d=0.2:alpha=1[title];"
        f"[bg][logo]overlay=x=(W-w)/2:y=H*0.36-h/2:eval=frame[c1];"
        f"[c1][title]overlay=x=(W-w)/2:y='H*0.60+36*{ease_out(0.2, 0.3)}':eval=frame"
    )
    if not line:
        return inputs, graph + ",format=yuv420p[v]"
    words = line.rsplit(" ", 1)
    parts = [(words[0] + " ", DIM), (words[1], AI)] if len(words) == 2 and words[1].upper() == "AI" else [(line, DIM)]
    text_png(parts, lp, font="Inter-Bold.ttf", size=54, tracking=0)
    inputs += loop + ["-i", str(lp)]
    graph += (f"[c2];[2:v]format=rgba,fade=t=in:st=0.4:d=0.2:alpha=1[line];"
              f"[c2][line]overlay=x=(W-w)/2:y='H*0.60+130+24*{ease_out(0.4, 0.3)}':eval=frame,format=yuv420p[v]")
    return inputs, graph
