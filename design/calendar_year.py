"""Sample calendar for the example screens: 12 months from December 2026. Training is on weekdays and is left out of month and year."""
from datetime import date, timedelta as td
TODAY=date(2026,12,7); FIRST=date(2026,12,1)
CAMP=(date(2027,1,11),date(2027,1,17),'Training camp','Beispielhausen')
RACE=(date(2027,1,23),'Indoor race','Musterstadt')
ONE={date(2026,12,9):(11,12,'meeting','Nordlauf call'),date(2026,12,10):(15,16,'clash','Squad meeting'),date(2026,12,11):(13,14,'meeting','Athlete reps'),
     date(2026,12,13):(18,21,'meeting','Family dinner'),date(2026,12,15):(10.5,11.5,'meeting','Anti-doping class')}
CALLS={date(2026,12,7),date(2026,12,14),date(2026,12,21),date(2026,12,28),date(2027,1,4)}
camp=lambda d:CAMP[0]<=d<=CAMP[1]
def events(d):
    e=[]
    if camp(d) or d==RACE[0]: return e
    if d.weekday()<5: e.append((8,10,'training','Morning training'))
    if d.weekday() in (1,3): e.append((14,16.5,'training','Intensive training'))
    if d.weekday()==2: e.append((15,17,'recovery','Recovery'))
    if d in ONE: e.append(ONE[d])
    if d in CALLS: e.append((18,18.5,'meeting','Team call'))
    return sorted(e)
def months():
    y,m=FIRST.year,FIRST.month
    for _ in range(12):
        yield date(y,m,1); m+=1
        if m>12: y,m=y+1,1
def days_of(first):
    d=first
    while d.month==first.month: yield d; d+=td(1)
key=lambda d:f'{d.year}-{d.month:02d}'
monday=lambda d:d-td(d.weekday())
