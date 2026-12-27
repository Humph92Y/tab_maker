"""Generate original PDF exercises and independent labels before any fitting.

The prior diagnostic exercises are reserved. Use --exclude to reserve more.
Use --split train/dev/test separately. Paths and PDF metadata are not features.
"""
import argparse
import hashlib
import json
import random
import subprocess
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import spacing_data as sd
import train_stems as st

KINDS = ['plain', 'paired', 'stems', 'chords', 'rests', 'compound', 'vector']
VALUES = dict(zip(sd.VALUES, ['16', '8', '8.', '4', '4.', '2', '2.']))


def exclusions(extra):
    known = set()
    for name, n, seed in [('train', 12000, 8011), ('dev', 160, 1001), ('test', 320, 7001)]:
        rng = random.Random(seed)
        ps = sd.patterns(rng, n, name)
        known.update(ps)
        if name == 'train':
            for p in ps:
                sd.columns(rng, p)
            known.update(tuple(p) for p, _ in sd.common_patterns(rng, 4000))
    for seed, n, test in [(4381, 24000, False), (8136, 4000, True)]:
        rng = random.Random(seed)
        for _ in range(n):
            for _ in st.sample(rng, test, known):
                pass
    # Reserve prior random diagnosis and dotted-rhythm controls too.
    rng = random.Random(448721)
    prior = set()
    while len(prior) < 128:
        p = sd.pattern(rng)
        if 4 <= len(p) <= 10 and p not in known:
            prior.add(p)
    known.update(prior)
    for i in range(16):
        cells = [(2, 2) if (i >> j) & 1 else (4,) for j in range(4)]
        known.add(sum(cells, ()))
        for j in range(4):
            known.add(sum(cells[:j]+[(3, 1)]+cells[j+1:], ()))
    for path in extra:
        known.update(tuple(p) for p, _ in json.loads(path.read_bytes()))
    return known


def generate(known):
    rng = random.Random(7382916)
    for split in ['test', 'dev', 'train']:
        for kind in KINDS:
            meter = (6, 8) if kind == 'compound' else (4, 4)
            rows = []
            count = dict(test=120, dev=64, train=240)[split]
            if split == 'train' and kind == 'plain':
                count = 1200
            if split == 'train' and kind == 'compound':
                count = 128
            while len(rows) < count:
                left = 16 if meter == (4, 4) else 12
                rhythm = []
                while left:
                    n = sum(v <= left for v in sd.VALUES)
                    v = rng.choices(sd.VALUES[:n], sd.WEIGHTS[:n])[0]
                    rhythm.append(v)
                    left -= v
                key = tuple(rhythm)
                if not 4 <= len(key) <= 10 or key in known:
                    continue
                known.add(key)
                cols = sd.columns(rng, key, single=True)
                if kind in ['chords', 'compound', 'vector']:
                    for i in range(rng.randrange(2), len(cols), 3):
                        s, f = cols[i][0]
                        cols[i] = sorted([[s, f], [s+1 if s < 5 else 4, f]])
                if kind in ['rests', 'compound', 'paired', 'vector']:
                    for i in rng.sample(range(len(cols)), rng.choice([1, 1, 2])):
                        cols[i] = []
                rows.append((key, cols))
            yield split, kind, meter, rows


def pitch(s, f):
    midi = (64, 59, 55, 50, 45, 40)[s]+f
    octave = midi//12-4
    return 'c cis d dis e f fis g gis a ais b'.split()[midi % 12] + "'"*octave + ','*(-octave)


def music(rows, tab):
    lines = []
    for i, (p, cols) in enumerate(rows):
        items = []
        for d, c in zip(p, cols):
            if not c:
                item = 'r'+VALUES[d]
            elif len(c) == 1:
                s, f = c[0]
                item = pitch(s, f)+VALUES[d]+(('\\'+str(s+1)) if tab else '')
            else:
                item = '<'+' '.join(pitch(s, f)+'\\'+str(s+1) for s, f in c)+'>'+VALUES[d]
            items.append(item)
        lines.append(' '.join(items)+(' |' if i % 2 == 0 else r' | \break'))
    return '\n'.join(lines)


def engrave(folder, split, kind, meter, rows, exe):
    # Different staff sizes and line lengths at each split.
    size = {'train': 18, 'dev': 20, 'test': 19}[split]
    if kind in ['rests', 'compound']:
        size -= 2
    time = r'\time %s/%s' % meter
    src = [r'\version "2.26.0"', '#(set-global-staff-size %s)' % size,
           r'\paper { indent = 0\mm tagline = ##f ragged-last = ##f }', r'\score {']
    if kind == 'paired':
        src += [r'\new StaffGroup << \new Staff { \clef "treble_8"', time, music(rows, False), '}']
    src += [r'\new TabStaff {', r'\tabFullNotation' if kind not in ['plain', 'paired'] else '',
            time, music(rows, True), '}']
    if kind == 'paired':
        src += ['>>']
    src += ['}']
    (folder/(kind+'.ly')).write_text('\n'.join(src))
    with (folder/(kind+'.log')).open('wb') as f:
        subprocess.run([exe, '-dno-point-and-click', '-o', kind, kind+'.ly'], cwd=folder,
                       stdout=f, stderr=f, check=True)


def vector(folder, split, rows, font):
    # Independent renderer. Outlined SMuFL rests and flags, variable digit fonts,
    # line spacing, stroke widths, margins and upward/downward stems.
    from fontTools.pens.basePen import BasePen
    from fontTools.ttLib import TTFont
    from reportlab.pdfgen.canvas import Canvas
    doc = Canvas(str(folder/'vector.pdf'), pagesize=(596, 842), invariant=True)
    ft = TTFont(font)
    glyphs, cmap = ft.getGlyphSet(), ft.getBestCmap()

    class Pen(BasePen):
        def _moveTo(self, p): self.path.moveTo(*p)
        def _lineTo(self, p): self.path.lineTo(*p)
        def _curveToOne(self, a, b, c): self.path.curveTo(*a, *b, *c)
        def _closePath(self): self.path.close()

    def glyph(code, x, y):
        scale = sp*4/ft['head'].unitsPerEm
        doc.saveState()
        doc.translate(x, y)
        doc.scale(scale, scale)
        pen = Pen(glyphs)
        pen.path = doc.beginPath()
        glyphs[cmap[code]].draw(pen)
        doc.drawPath(pen.path, stroke=0, fill=1)
        doc.restoreState()

    rng = random.Random(769+len(rows))
    for i in range(0, len(rows), 2):
        y = 773-i//2 % 7*111
        sp = rng.uniform(5.4, 7.15)
        face = rng.choice(['Times-Roman', 'Helvetica-Bold', 'Helvetica'])
        doc.setFont(face, sp*1.2)
        doc.setLineWidth(sp*.065)
        for s in range(6):
            doc.line(30, y-s*sp, 566, y-s*sp)
        for x in [30, 298, 566]:
            doc.line(x, y, x, y-5*sp)
        for k, (p, cols) in enumerate(rows[i:i+2]):
            x = 43+268*k
            power = rng.uniform(.46, .78)
            gaps = [v**power+rng.uniform(.25, .65) for v in p]
            for d, c, gap in zip(p, cols, gaps):
                q = d//3*2 if d in (3, 6, 12) else d
                log = (16//q).bit_length()-1
                if c:
                    for s, f in c:
                        cy = y-s*sp
                        doc.setFillGray(1)
                        doc.rect(x-.75*sp, cy-.45*sp, 1.5*sp, .9*sp, stroke=0, fill=1)
                        doc.setFillGray(0)
                        doc.drawCentredString(x, cy-sp*.4, str(f))
                    direction = 1 if c[0][0] >= 3 else -1
                    cy = y-c[0 if direction > 0 else -1][0]*sp
                    tip = cy+direction*3.7*sp
                    doc.setLineWidth(.1*sp)
                    doc.line(x, cy+direction*.62*sp, x, tip)
                    if log >= 3:
                        glyph(0xE240+2*(log-3)+int(direction < 0), x, tip)
                    dot_y = y-c[0][0]*sp+.5*sp
                else:
                    glyph(0xE4E3+log, x-.54*sp, y-2.5*sp)
                    dot_y = y-2.5*sp
                if q != d:
                    glyph(0xE1E7, x+.95*sp, dot_y)
                x += 248*gap/sum(gaps)
        if i//2 % 7 == 6:
            doc.showPage()
    doc.save()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('folder', type=Path)
    ap.add_argument('--exclude', type=Path, nargs='*', default=[])
    ap.add_argument('--lilypond', required=True)
    ap.add_argument('--bravura', required=True)
    ap.add_argument('--split', choices=['train', 'dev', 'test', 'all'], default='all')
    args = ap.parse_args()
    known = exclusions(args.exclude)
    print('previously used patterns', len(known), flush=True)
    jobs = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        for split, kind, meter, rows in generate(known):
            if args.split not in (split, 'all'):
                continue
            folder = args.folder / split
            folder.mkdir(parents=True, exist_ok=True)
            (folder/(kind+'.json')).write_text(json.dumps(rows, separators=(',', ':')))
            if kind == 'vector':
                vector(folder, split, rows, args.bravura)
            else:
                jobs.append(pool.submit(engrave, folder, split, kind, meter, rows, args.lilypond))
        for job in jobs:
            job.result()
    for split in ('train', 'dev', 'test'):
        folder = args.folder / split
        if not folder.exists():
            continue
        digests = {f.name: hashlib.sha256(f.read_bytes()).hexdigest()
                   for f in folder.iterdir() if f.suffix in ('.pdf', '.json')}
        (folder/'SHA256.txt').write_text('\n'.join(v+'  '+k for k, v in sorted(digests.items())))


if __name__ == '__main__':
    main()
