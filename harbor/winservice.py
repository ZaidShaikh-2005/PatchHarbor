"""SCM entry point run as a dedicated unprivileged service account."""
import ctypes as ct
from ctypes import wintypes as wt
from pathlib import Path
import sys

def run(root):
    import uvicorn
    from .store import Store
    from .web import create_app
    from .launcher import model_process
    from .policy import live_only
    live_only()
    api=ct.WinDLL('advapi32',use_last_error=True)
    handler=ct.WINFUNCTYPE(wt.DWORD,wt.DWORD,wt.DWORD,ct.c_void_p,ct.c_void_p)
    entry=ct.WINFUNCTYPE(None,wt.DWORD,ct.POINTER(wt.LPWSTR))
    class Status(ct.Structure):
        _fields_=[(key,wt.DWORD) for key in ('kind','state','accept','error','specific','checkpoint','hint')]
    class Record(ct.Structure):
        _fields_=[('name',wt.LPWSTR),('main',entry)]
    api.RegisterServiceCtrlHandlerExW.argtypes=(wt.LPCWSTR,handler,ct.c_void_p)
    api.RegisterServiceCtrlHandlerExW.restype=wt.HANDLE
    api.SetServiceStatus.argtypes=(wt.HANDLE,ct.POINTER(Status))
    api.StartServiceCtrlDispatcherW.argtypes=(ct.POINTER(Record),)
    name='PatchHarbor'
    handle=None
    server=None
    def report(state,err=0):
        status=Status(16,state,5 if state==4 else 0,err,0,1 if state in (2,3) else 0,18000)
        api.SetServiceStatus(handle,ct.byref(status))
    @handler
    def control(code,event,data,context):
        if code in (1,5):
            report(3)
            if server:
                server.should_exit=True
        elif code==4:
            report(4)
        return 0
    @entry
    def service(argc,argv):
        nonlocal handle,server
        handle=api.RegisterServiceCtrlHandlerExW(name,control,None)
        if not handle:
            return
        report(2)
        try:
            workspace=Store(root)
            app=create_app(workspace)
            conf=uvicorn.Config(app,host='127.0.0.1',port=8765,log_config=None,access_log=False,proxy_headers=False)
            server=uvicorn.Server(conf)
            report(4)
            with model_process(workspace):
                server.run()
            report(1)
        except BaseException:
            report(1,1064)
    services=(Record*2)(Record(name,service),Record(None,entry()))
    if not api.StartServiceCtrlDispatcherW(services):
        raise ct.WinError(ct.get_last_error())

if __name__=='__main__':
    run(Path(sys.argv[1]))
