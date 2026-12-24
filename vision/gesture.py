"""Local motion signal in aligned SFace frames. This cannot attest capture provenance."""
import numpy as np

def regional_change(aligned, gesture):
    if gesture not in ("blink","smile") or len(aligned)!=3:
        return False
    first,active,last=[x.astype(np.float32) for x in aligned]
    def delta(a,b):
        diff=a-b
        return np.abs(diff-np.median(diff))
    regions=[(43,60,23,52),(43,60,60,89)] if gesture=="blink" else [(78,105,27,85)]
    for y,z,x,w in regions:
        def score(a,b):
            d=delta(a,b)
            return float(d[y:z,x:w].mean()),float(d[60:76,25:87].mean())
        rest,_=score(first,last)
        for base in (first,last):
            motion,control=score(active,base)
            if motion<max(5,rest*1.1,control*1.15):
                return False
    return True


def gesture_sequence(aligned, gesture):
    """Check four cue samples against the same neutral start and finish."""
    if len(aligned)!=6 or gesture not in ("blink","smile"):
        return False
    detected=[regional_change([aligned[0],active,aligned[-1]],gesture)
              for active in aligned[1:-1]]
    # A blink can be brief. A smile must persist over successive observations.
    return any(detected) if gesture=="blink" else any(a and b for a,b in zip(detected,detected[1:]))


def tilt_feedback(angles):
    """Measure roll relative to neutral, allowing either direction."""
    if len(angles)!=6 or not np.isfinite(angles).all():
        return "Keep both eyes visible throughout the capture."
    if abs(angles[0])>9:
        return "Start upright with both eyes level."
    if abs(angles[-1])>9 or abs(angles[0]-angles[-1])>8:
        return "Straighten your head when step 3 appears."
    neutral=(angles[0]+angles[-1])/2
    offsets=[angle-neutral for angle in angles[1:-1]]
    if not any((a>=12 and b>=12) or (a<=-12 and b<=-12) for a,b in zip(offsets,offsets[1:])):
        return "During step 2, tilt your head about 15 degrees toward either shoulder and hold until step 3."
    return None
