"""Generate synthetic TAB exercises locally, score with the production JS reader."""
import argparse
import base64
import json
import random
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

# These families do not appear in train_digits.py.
FONTS = {'dev': ['corbel', 'corbelb', 'gadugi', 'gadugib'],
         'test': ['framd', 'Candarab', 'bahnschrift', 'cambriab', 'palab']}
PATTERNS = [[8, 8], [16, 16, 8], [8, 16, 16], [16]*4]


def example(folder, font, scale, pattern, vocal, r):
    k = 6
    sp = scale*k
    positions, goals, edges = [], [], [1]
    x = 3.5
    for measure in range(2):
        goals.append([])
        for group in range(2):
            n = r.choice([4, 5, 6])
            chord = [r.randrange(10) for _ in range(n)]
            goals[-1].append([4, list(enumerate(chord))])
            start = x
            x += r.uniform(3, 6)
            xs = []
            p = pattern if (group == 0 and measure == 0) else r.choice(PATTERNS)
            for d in p:
                xs.append(x)
                goals[-1].append([d, None])
                x += r.uniform(2.2, 3.7)
            positions.append((start, chord, xs, p))
        edges.append(x)
        x += 2.5

    width, height = round((edges[-1]+1)*scale), 26*scale
    sheet = Image.new('L', (width*k,height*k))
    draw = ImageDraw.Draw(sheet)
    alpha = r.randint(156,255)
    def line(x0,y0,x1,y1,size=.1):
        draw.line(tuple(round(q*sp) for q in (x0,y0,x1,y1)), alpha, max(1,round(sp*size)))

    if vocal:
        for i in range(5):
            line(1,4+i,edges[-1],4+i)
        for i in range(3, round(edges[-1]), 3):
            y = r.randint(4,8)
            draw.ellipse(((i-.45)*sp,(y-.4)*sp,(i+.45)*sp,(y+.4)*sp),alpha)
            line(i+.4,y,i+.4,y-3)
        line(3.4,2,edges[-1]-2,2,.38)
    for i in range(6):
        line(1,15+i,edges[-1],15+i)
    for edge in edges:
        line(edge,15,edge,20)
    face = ImageFont.truetype(str(folder / (font+'.ttf')), round(sp*1.13))
    baseline = 20 + r.uniform(1.55,2.3)
    for start, chord, xs, p in positions:
        for i, digit in enumerate(chord):
            cx,cy = round(start*sp), (15+i)*sp
            draw.rectangle((cx-.51*sp,cy-.2*sp,cx+.51*sp,cy+.2*sp),0)
            a,b,c,d = face.getbbox(str(digit))
            draw.text((round(cx-(a+c)/2),round(cy-(b+d)/2)),str(digit),alpha,font=face)
        if r.random() < .5:
            line(start,14.32,start,12.56,.15)
        else:
            line(start,20.55 if len(chord)==6 else 20, start,baseline,.14)
        slant = r.uniform(1.05,1.46)
        for pos in xs:
            line(pos,17.7,pos,baseline,.13)
            line(pos,17.8,pos+slant,16.25,.42)
        line(xs[0],baseline,xs[-1],baseline,.36)
        doubles = [xx for xx,d in zip(xs,p) if d==16]
        if doubles:
            line(doubles[0],baseline-.7,doubles[-1],baseline-.7,.36)
    ink = sheet.resize((width,height),Image.Resampling.LANCZOS).tobytes()
    return dict(w=width,h=height,ink=base64.b64encode(ink).decode(),gt=goals,
                font=font,sp=scale,pattern=pattern,vocal=vocal)


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--fonts',type=Path,default=Path('C:/Windows/Fonts'))
    cli.add_argument('--split',choices=FONTS,default='dev')
    cli.add_argument('--debug',action='store_true')
    args = cli.parse_args()
    r = random.Random(112 if args.split=='dev' else 591)
    samples = [example(args.fonts, f, s, p, v, r) for f in FONTS[args.split]
               for s in [6, 8, 11, 16, 20] for p in PATTERNS for v in [False,True]]
    result = subprocess.run(['node','tools/bench-strum.js']+(['--debug'] if args.debug else []),
                            input=json.dumps(samples),text=True)
    raise SystemExit(result.returncode)
