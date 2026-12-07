"""One icon set on a 24 grid, most icons in two tones of the same colour.
icon_shapes.json: p = strong tone, q = light tone; s = strokes of 2 with round ends, f = fills (even-odd).
Training, Strength and Recovery are Apple's SF Symbols. The rest is based on Tabler Icons 3.19.0 (MIT, icons/LICENSE)."""
import json, pathlib
LIGHT = .35
SHAPES = json.loads((pathlib.Path(__file__).parent/'icon_shapes.json').read_text())
def _layer(l): return ''.join(f'<path d="{d}"/>' for d in l.get('s',[]))+''.join(f'<path fill="currentColor" fill-rule="evenodd" stroke="none" d="{d}"/>' for d in l.get('f',[]))
# Optical balance: centre of the drawing and scale. Thin figures fill the box, solid shapes stay smaller, so all look the same size.
FIT = {'training':(12,11.95,1.2),'strength':(12.05,11.95,1.1),'recovery':(11.95,11.9,1.1),'competition':(12,12.5,.97),'meeting':(12.4,11.75,.93),
       'free':(12,12,.88),'cancelled':(12,12,.88),'clash':(12,11.75,.88),'mail':(12,12,.93),'place':(12,12.25,.94),'suspicious':(12,12,.91),
       'today':(12,12,1.02),'calendar':(12,12,.93),'account':(12,12,.91)}
def _fit(k,x):
    if k not in FIT: return x
    cx,cy,z = FIT[k]
    return f'<g transform="translate({12-cx*z:.3f} {12-cy*z:.3f}) scale({z})">{x}</g>'
P = {k:_fit(k,(f'<g opacity="{LIGHT}">{_layer(v["q"])}</g>' if 'q' in v else '')+_layer(v['p'])) for k,v in SHAPES.items()}
NAMES={'training':'Training','strength':'Strength','competition':'Competition','recovery':'Recovery','meeting':'Meeting','free':'Free time','clash':'Overlap','cancelled':'Cancelled','mail':'Original email','place':'Place','suspicious':'Suspicious','today':'Today','calendar':'Calendar','account':'Accounts','open':'Open','close':'Close'}
def ico(k,cls=''): return f'<svg class="icon {cls}" viewBox="0 0 24 24" aria-hidden="true">{P[k]}</svg>'
