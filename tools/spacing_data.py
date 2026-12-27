"""Original, labelled TAB exercises. No source music or PDF text is retained."""
import argparse
import hashlib
import json
import math
import random
import subprocess
from pathlib import Path

from reportlab.pdfgen.canvas import Canvas

# Rounded staff pitch (pt), text height / pitch, stroke / pitch, first inset / pitch.
# Aggregated from five local scores and free notation examples, plus random jitter.
STYLES = [(9.66, 1.10, .107, 2.27), (6.38, 1.57, .107, 1.74),
          (7.44, 1.10, .107, 3.53), (7.44, 1.10, .107, 3.71),
          (5.95, 1.10, .10, 1.78), (7.47, 1.16, .127, 1.24)]
# Ticks in multiples of a sixteenth. Each pattern fills 4/4.
VALUES = [1, 2, 3, 4, 6, 8, 12]
WEIGHTS = [20, 34, 7, 27, 6, 5, 1]


def pattern(r):
    left, out = 16, []
    while left:
        n = sum(v <= left for v in VALUES)
        v = r.choices(VALUES[:n], WEIGHTS[:n])[0]
        out.append(v)
        left -= v
    return tuple(out)


def fold(p):
    return hashlib.sha256(bytes(p)).digest()[0] % 5


def patterns(r, count, split):
    out, seen = [], set()
    while len(out) < count:
        p = pattern(r)
        if len(p) < 3 or len(p) > 11:
            continue
        if split == 'train':
            if fold(p) < 2:
                continue
        elif fold(p) != int(split == 'dev') or p in seen:
            continue
        seen.add(p)
        out.append(p)
    return out


def columns(r, p, single=False):
    result = []
    for _ in p:
        size = 1 if single else r.choices([1, 2, 3], [77, 16, 7])[0]
        result.append([[s, r.randrange(13)] for s in sorted(r.sample(range(6), size))])
    return result


def common_patterns(r, count):
    """Balance beat-aligned rhythms against less regular random walks."""
    rows = []
    while len(rows) < count:
        cells = [(4,), (2, 2), (3, 1), (2, 1, 1), (1, 2, 1), (1, 1, 2), (1, 1, 1, 1)]
        p = sum(r.choices(cells, [51, 26, 7, 4, 4, 4, 4], k=4), ())
        if fold(p) >= 2 and len(p) <= 11:
            rows.append((p, columns(r, p)))
    return rows


def render(out, rows, seed, arrows=False):
    """Two independent bars per system. Draw all labels from the pre-layout events."""
    r = random.Random(seed)
    doc = Canvas(str(out.with_suffix('.pdf')), pagesize=(596, 842), invariant=True)
    doc.setTitle('TAB practice | ' + out.name)
    for i in range(0, len(rows), 2):
        j = (i // 2) % 8
        y = 782 - j * 98
        sp, h, lw, pad = r.choice(STYLES)
        sp *= r.uniform(.91, 1.06)
        h *= sp * r.uniform(.95, 1.05)
        face = r.choice(['Helvetica', 'Helvetica-Bold', 'Times-Roman'])
        if j == 0:
            doc.setFont('Helvetica-Bold', 10)
            doc.drawString(34, 812, 'TAB   /   ' + out.name.upper() + '     +     4/4')
            doc.drawRightString(562, 812, str(i // 16 + 1))
        doc.setLineWidth(.32)
        for k in range(6):
            doc.line(34, y - k * sp, 562, y - k * sp)
        doc.setLineWidth(lw * sp)
        for x in (34, 298, 562):
            doc.line(x, y, x, y - 5 * sp)
        for k, (pattern_, notes) in enumerate(rows[i:i+2]):
            x0 = 34 + 264 * k
            x = x0 + sp * r.uniform(.85, 1.23) * pad
            power = r.uniform(.38, 1.06)
            base = r.uniform(.0, .38)
            mode = r.randrange(4)
            jitter = r.uniform(.01, .092)
            gaps = []
            for d in pattern_:
                width = (1 + math.log2(d) * r.uniform(.53, .60)) if mode == 0 else d ** power + base
                gaps.append(width * r.uniform(1-jitter, 1+jitter))
            gaps[-1] *= r.uniform(.50, 1.35)
            if out.name == 'train' and i >= 12000:
                gaps[-1] *= r.uniform(.57, 1.48)
                gaps[0] *= r.uniform(.94, 1.22)
            if arrows:
                # Condition on a clear stroke, or an ordinary bar with the same chord nearby.
                arrow = (i + k) % 4 in (0, 3)
                x = x0 + (r.uniform(7.2, 9.4) if arrow else r.uniform(1.1, 2.5)) * sp
                if arrow:
                    a = x - sp * r.uniform(.95, 1.46)
                    up = r.choice([True, False])
                    top, bottom = y + sp * .33, y - sp * 5.42
                    doc.line(a, top, a, bottom)
                    tip, dy = (top, -.92*sp) if up else (bottom, .92*sp)
                    path = doc.beginPath()
                    path.moveTo(a - .34*sp, tip+dy)
                    path.lineTo(a, tip)
                    path.lineTo(a + .34*sp, tip+dy)
                    path.close()
                    doc.drawPath(path, fill=1, stroke=0)
            scale = (x0 + 264 - x) / sum(gaps)
            doc.setFont(face, h)
            for col, gap in zip(notes, gaps):
                for string, fret in col:
                    cy = y - string * sp
                    width = doc.stringWidth(str(fret), face, h)
                    doc.setFillGray(1)
                    doc.rect(x - width/2 - .4, cy - h*.36, width + .8, .72*h, fill=1, stroke=0)
                    doc.setFillGray(0)
                    doc.drawCentredString(x, cy - .35*h, str(fret))
                x += gap * scale
        if j == 7:
            doc.showPage()
    doc.save()
    out.with_suffix('.json').write_text(json.dumps(rows, separators=(',', ':')))


def engrave(out, rows, exe):
    """Independent renderer reserved for evaluation. Explicit string for every digit."""
    text = [r'\version "2.26.0"', r'\paper { indent = 0\mm tagline = ##f ragged-last = ##f }',
            r'\score { \new TabStaff { \time 4/4']
    letters = 'c cis d dis e f fis g gis a ais b'.split()
    lengths = dict(zip(VALUES, ['16', '8', '8.', '4', '4.', '2', '2.']))
    for i, (p, cols) in enumerate(rows):
        for d, [(s, f)] in zip(p, cols):
            pitch = (64, 59, 55, 50, 45, 40)[s] + f
            octave = pitch // 12 - 4
            text.append(letters[pitch % 12] + "'" * octave + ',' * -octave + lengths[d] + '\\' + str(s+1))
        text.append(r'| \break' if i % 2 else '|')
    text.append('} }')
    out.with_suffix('.ly').write_text('\n'.join(text))
    subprocess.run([exe, '-dno-point-and-click', '-o', out.name, out.name+'.ly'], cwd=out.parent, check=True)
    out.with_suffix('.json').write_text(json.dumps(rows, separators=(',', ':')))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--lilypond', help='absolute path to LilyPond 2.26.0')
    args = parser.parse_args()
    dest = args.folder
    dest.mkdir(parents=True, exist_ok=True)
    for name, count, seed in [('dev', 160, 1001), ('test', 320, 7001), ('train', 12000, 8011)]:
        r = random.Random(seed)
        ps = patterns(r, count, name)
        rows = [(p, columns(r, p, single=name == 'test')) for p in ps]
        if name == 'train':
            rows.extend(common_patterns(r, 4000))
        render(dest / name, rows, seed+1)
        if args.lilypond and name == 'test':
            engrave(dest / 'lily', rows, args.lilypond)
    r = random.Random(5050)
    controls = [([16], [[[s, r.randrange(9)] for s in range(1, 6)]]) for _ in range(96)]
    render(dest / 'strokes', controls, 5051, arrows=True)


if __name__ == '__main__':
    main()
