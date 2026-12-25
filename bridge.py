"""VDL public YouTube adapter. No browser profile or credentials."""
import sys, os, json, zipfile, shutil
from pathlib import Path
BIN = Path(__file__).resolve().parent / 'bin'
sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

def unpack(wheel, target):
    with zipfile.ZipFile(wheel) as z:
        if sum(f.file_size for f in z.infolist()) > 60000000:
            raise ValueError('Слишком большой пакет')
        for f in z.infolist():
            if f.is_dir():
                continue
            parts = f.filename.split('/')
            if not (parts[0]=='pytubefix' or parts[0].startswith('pytubefix-') and parts[0].endswith('.dist-info')):
                raise ValueError('Неизвестный состав пакета')
            if any(p in ('','.','..') or '\\' in p or ':' in p for p in parts):
                raise ValueError('Неверный путь')
            dest=target.joinpath(*parts)
            dest.parent.mkdir(parents=True,exist_ok=True)
            with z.open(f) as src, dest.open('xb') as out:
                shutil.copyfileobj(src,out)

def run(mode,*args):
    package=BIN/'pytubefix'
    if mode=='prepare':
        package=Path(args[1])
        unpack(args[0],package)
    sys.path.insert(0,str(package))
    if os.name!='nt':
        sys.path.append(str(BIN/'python/Lib/site-packages'))
    import nodejs_wheel.executable
    nodejs_wheel.executable.ROOT_DIR=str(BIN) if os.name=='nt' else '/usr'
    import pytubefix
    if mode in ('version','prepare'):
        return pytubefix.__version__
    video=pytubefix.YouTube(args[0],use_oauth=False,allow_oauth_cache=False)
    streams=list(video.streams)
    audios=[s for s in streams if s.type=='audio' and s.subtype=='mp4']
    videos=[s for s in streams if s.type=='video' and s.subtype=='mp4' and s.resolution and (s.is_progressive or audios)]
    def height(s):
        return int(s.resolution.rstrip('p'))
    if not videos and not audios:
        raise ValueError('Нет открытых потоков MP4 или M4A.')
    if mode=='analyze':
        return dict(title=video.title,duration=video.length,heights=sorted(set(map(height,videos)),reverse=True),audio=bool(audios))
    q=args[1]
    def save(stream,name):
        return Path(stream.download(output_path=os.getcwd(),filename=name+'.mp4',timeout=30,skip_existing=False)).name
    if q in ('mp3','m4a','flac'):
        return [save(max(audios or videos,key=lambda s:s.bitrate or 0),'audio')]
    available=[s for s in videos if q=='best' or height(s)<=int(q)]
    if not available:
        raise ValueError('Нет выбранного качества.')
    stream=max(available,key=lambda s:(height(s),s.is_progressive,s.bitrate or 0))
    files=[save(stream,'video')]
    if not stream.is_progressive:
        files.append(save(max(audios,key=lambda s:s.bitrate or 0),'audio'))
    return files

if __name__=='__main__':
    try:
        print(json.dumps(run(*sys.argv[1:])))
    except Exception as e:
        sys.exit(type(e).__name__+' '+str(e)[:400])
