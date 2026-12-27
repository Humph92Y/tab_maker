"""Extra layout tests only. Run after rhythm_data.py. Never used for fitting."""
import argparse
import json
import random
import subprocess
from pathlib import Path

from rhythm_data import music, sd, exclusions


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('folder', type=Path)
    ap.add_argument('--exclude', type=Path, nargs='*', default=[])
    ap.add_argument('--lilypond', required=True)
    args = ap.parse_args()
    folder = args.folder/'transfer'
    folder.mkdir(exist_ok=True)
    previous = [f for split in ['train', 'dev', 'test'] for f in (args.folder/split).glob('*.json')]
    known = exclusions(args.exclude+previous)
    rng = random.Random(3781774)
    for kind in ['triple', 'independent', 'manual']:
        rows = []
        while len(rows) < 96:
            left = 12 if kind == 'triple' else 16
            p = []
            while left:
                n = sum(v <= left for v in sd.VALUES)
                v = rng.choices(sd.VALUES[:n], sd.WEIGHTS[:n])[0]
                p.append(v)
                left -= v
            if not 4 <= len(p) <= 9 or tuple(p) in known:
                continue
            known.add(tuple(p))
            cols = sd.columns(rng, p, single=kind == 'manual')
            if kind != 'manual':
                cols[rng.randrange(len(p))] = []
            rows.append((p, cols))
        if kind == 'manual':
            # Hand-spaced numbers with family changes, margin jitter and no duration signs.
            sd.render(folder/kind, rows, 8124244)
            continue
        # Three bars per line, mixed single/double/triple stops and rests. One
        # layout places an unrelated monophonic staff above the marked TAB.
        ts = '3/4' if kind == 'triple' else '4/4'
        src = [r'\version "2.26.0"', '#(set-global-staff-size 16)',
               r'\paper { indent = 0\mm tagline = ##f ragged-last = ##f }', r'\score {']
        if kind == 'independent':
            src += [r'\new StaffGroup << \new Staff { \time 4/4']
            for _ in rows:
                src.append(' '.join(rng.choice(["d'", "e'", "g'", "a'"])+'4' for i in range(4))+' |')
            src.append('}')
        src += [r'\new TabStaff { \tabFullNotation \time '+ts]
        for i, line in enumerate(music(rows, True).splitlines()):
            src.append(line.replace(r'\break', '')+(r' \break' if i % 3 == 2 else ''))
        src.append('}')
        if kind == 'independent':
            src.append('>>')
        src.append('}')
        (folder/(kind+'.ly')).write_text('\n'.join(src))
        (folder/(kind+'.json')).write_text(json.dumps(rows))
        with (folder/(kind+'.log')).open('wb') as f:
            subprocess.run([args.lilypond, '-dno-point-and-click', '-o', kind, kind+'.ly'],
                           cwd=folder, stdout=f, stderr=f, check=True)
    print('transfer forms', 3*len(rows))


if __name__ == '__main__':
    main()
