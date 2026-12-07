"""One icon set on a 24 grid, most icons in two tones of the same colour.
icon_shapes.json: p = strong tone, q = light tone; s = strokes of 2 with round ends, f = fills (even-odd).
Training, Strength and Recovery are Apple's SF Symbols. The rest is based on Tabler Icons 3.19.0 (MIT, icons/LICENSE)."""
import json, pathlib
LIGHT = .35
SHAPES = json.loads((pathlib.Path(__file__).parent/'icon_shapes.json').read_text())
def _layer(l): return ''.join(f'<path d="{d}"/>' for d in l.get('s',[]))+''.join(f'<path fill="currentColor" fill-rule="evenodd" stroke="none" d="{d}"/>' for d in l.get('f',[]))
P = {k:(f'<g opacity="{LIGHT}">{_layer(v["q"])}</g>' if 'q' in v else '')+_layer(v['p']) for k,v in SHAPES.items()}
NAMES={'training':'Training','strength':'Strength','competition':'Competition','recovery':'Recovery','meeting':'Meeting','free':'Free time','clash':'Overlap','cancelled':'Cancelled','mail':'Original email','place':'Place','suspicious':'Suspicious','today':'Today','calendar':'Calendar','account':'Accounts','open':'Open','close':'Close'}
def ico(k,cls=''): return f'<svg class="icon {cls}" viewBox="0 0 24 24" aria-hidden="true">{P[k]}</svg>'
