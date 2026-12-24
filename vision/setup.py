import hashlib, json, pathlib, subprocess, sys, urllib.request
root = pathlib.Path(__file__).resolve().parent
(root / 'models').mkdir(exist_ok=True)
subprocess.check_call([sys.executable, '-m', 'pip', 'install', '--upgrade', '--target', str(root / 'runtime'), '--only-binary=:all:', 'numpy==2.2.6', 'opencv-python-headless==4.13.0.92', 'onnxruntime==1.23.2'])
for name, model in json.loads((root/'models.json').read_text()).items():
    dest = root/'models'/(name+'.onnx')
    if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest()==model['sha']:
        continue
    data=urllib.request.urlopen(model['url'], timeout=180).read()
    if hashlib.sha256(data).hexdigest()!=model['sha']:
        raise ValueError('Model integrity error: '+name)
    dest.write_bytes(data)
subprocess.check_call([sys.executable, str(root/'evaluate.py'), '--test'])


