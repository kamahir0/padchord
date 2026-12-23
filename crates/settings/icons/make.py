"""アイコンを描く。絵を変えたいときだけ `python3 crates/settings/icons/make.py` を実行する。

「−」を押しながら「●」（録画）を表す。
"""
import struct
import zlib
from pathlib import Path

GREEN, WHITE, RED = (11, 107, 79), (255, 255, 255), (217, 56, 43)
SAMPLES = 4


def inside_box(x, y, cx, cy, half_w, half_h, radius):
    dx = max(abs(x - cx) - half_w + radius, 0)
    dy = max(abs(y - cy) - half_h + radius, 0)
    return dx * dx + dy * dy <= radius * radius


def color_at(x, y):
    if not inside_box(x, y, 0.5, 0.5, 0.48, 0.48, 0.2):
        return None
    if inside_box(x, y, 0.69, 0.5, 0.15, 0.15, 0.15):
        return RED
    if inside_box(x, y, 0.5, 0.5, 0.40, 0.22, 0.22):
        return GREEN if inside_box(x, y, 0.31, 0.5, 0.10, 0.035, 0.03) else WHITE
    return GREEN


def pixels(size):
    """左上から順の (r, g, b, a)。"""
    for row in range(size):
        for column in range(size):
            hits = [
                color_at((column + (i + 0.5) / SAMPLES) / size, (row + (j + 0.5) / SAMPLES) / size)
                for i in range(SAMPLES)
                for j in range(SAMPLES)
            ]
            shown = [hit for hit in hits if hit]
            if not shown:
                yield (0, 0, 0, 0)
                continue
            mean = [round(sum(channel) / len(shown)) for channel in zip(*shown)]
            yield (*mean, round(255 * len(shown) / len(hits)))


def png(size):
    data = list(pixels(size))
    rows = b"".join(b"\0" + bytes(v for p in data[y * size : (y + 1) * size] for v in p) for y in range(size))

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


def bitmap(size):
    data = list(pixels(size))
    header = struct.pack("<IiiHHIIiiII", 40, size, size * 2, 1, 32, 0, 0, 0, 0, 0, 0)
    body = b"".join(bytes((b, g, r, a)) for y in reversed(range(size)) for r, g, b, a in data[y * size : (y + 1) * size])
    return header + body + bytes((size + 31) // 32 * 4 * size)


def ico(sizes):
    images = [png(size) if size >= 256 else bitmap(size) for size in sizes]
    offset = 6 + 16 * len(images)
    entries = b""
    for size, image in zip(sizes, images):
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(image), offset)
        offset += len(image)
    return struct.pack("<HHH", 0, 1, len(images)) + entries + b"".join(images)


here = Path(__file__).parent
(here / "icon.png").write_bytes(png(256))
(here / "icon.ico").write_bytes(ico([16, 24, 32, 48, 256]))
