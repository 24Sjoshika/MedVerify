def missed(plan, measurements):
    """Require both samples of each pose relative to the first neutral pair."""
    if (len(plan)!=4 or plan[-1]!="eyes" or plan[0]!="centre"
            or sorted(plan[1:3])!=["left","right"] or len(measurements)!=8):
        raise ValueError("Incomplete movement challenge.")
    return [pose for i,pose in enumerate(plan[:-1])
            if not held(pose,measurements[:2],measurements[2*i:2*i+2])]

def held(pose,baseline_pair,samples):
    if len(samples)!=2 or len(baseline_pair)!=2:
        return False
    baseline=sum(x for x,_ in baseline_pair)/2
    distance=sum(w for _,w in baseline_pair)/2
    if not distance>0:
        raise ValueError("Invalid camera distance.")
    def matches(pose,yaw,width):
        delta=yaw-baseline
        if not width>0:
            return False
        if pose=="centre":
            return abs(yaw)<.14 and abs(delta)<.09
        if pose not in ("left","right"):
            return False
        turn=1 if pose=="left" else -1
        return turn*delta>.14 and turn*yaw>.08
    return all(matches(pose,*sample) for sample in samples)


def eye_feedback(points, width, height):
    # Coordinates match the centred square SVG shifted up by 6% of video height.
    unit=min(width,height)
    (x1,y1),(x2,y2)=sorted(points,key=lambda p:p[0])
    if x2-x1 < .155*unit:
        return "Align both eyes with the outlines. Your eyes appear too small in the frame."
    if x2-x1 > .305*unit:
        return "Move slightly back so both eyes fit the guides."
    if abs(y1-y2)>.055*unit:
        return "Level your head so both eyes line up."
    dx=(x1+x2)/2-width/2
    dy=(y1+y2)/2-.44*height
    if abs(dy)>.042*unit:
        return "Move your face up slightly." if dy>0 else "Move your face down slightly."
    if abs(dx)>.055*unit:
        return "Move right in the preview." if dx>0 else "Move left in the preview."
    for (x,y),offset in zip(((x1,y1),(x2,y2)),(-.115,.115)):
        if ((x-width/2-offset*unit)/(.082*unit))**2+((y-.44*height)/(.054*unit))**2>1:
            return "Align both eyes inside the outlines and hold still."
    return ""
