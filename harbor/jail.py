"""This trusted bootstrap runs inside a read-only container before repository imports."""
import ctypes
import errno
import io
import json
import os
import resource
import sys
import unittest

def restrict():
    lib=ctypes.CDLL('libseccomp.so.2')
    lib.seccomp_init.restype=ctypes.c_void_p
    ctx=ctypes.c_void_p(lib.seccomp_init(0x00050000|errno.EPERM))
    if not ctx:
        raise RuntimeError('No syscall filter')
    # One process, stdout and stderr, read-only runtime and source mounts.
    names="""read write readv writev pread64 close fstat stat lstat newfstatat statx
    access faccessat faccessat2 open openat readlink readlinkat lseek getcwd
    getdents64 fcntl ioctl dup dup2 dup3 brk mmap munmap mremap mprotect madvise
    getpid getppid gettid getuid geteuid getgid getegid uname clock_gettime
    clock_nanosleep nanosleep gettimeofday time getrandom sched_yield sched_getaffinity
    rt_sigaction rt_sigprocmask rt_sigreturn sigaltstack futex exit exit_group
    getrusage times getrlimit restart_syscall sysinfo poll ppoll select pselect6"""
    for name in names.split():
        number=lib.seccomp_syscall_resolve_name(name.encode())
        if number>=0 and lib.seccomp_rule_add(ctx,0x7fff0000,number,0):
            raise RuntimeError('Cannot restrict calls')
    if lib.prctl(38,1,0,0,0) or lib.seccomp_load(ctx):
        raise RuntimeError('Cannot install syscall filter')

def run():
    mode,seconds,mb,pattern=sys.argv[1:]
    for key,n in [(resource.RLIMIT_AS,int(mb)*1048576),(resource.RLIMIT_CPU,int(seconds)),
                  (resource.RLIMIT_FSIZE,0),(resource.RLIMIT_CORE,0),(resource.RLIMIT_NOFILE,64)]:
        resource.setrlimit(key,(n,n))
    if mode=='bubblewrap':
        restrict()
    sys.path[:0]=['/work','/work/src']
    suite=unittest.defaultTestLoader.discover('/work',pattern=pattern)
    runner=unittest.TextTestRunner(verbosity=2)
    result=runner.run(suite)
    info={'run':result.testsRun,'fail':len(result.failures),'error':len(result.errors),
          'skipped':len(result.skipped),'success':result.wasSuccessful(),
          'failed':[str(t)[:140] for t,_ in result.failures+result.errors][:15]}
    print('HARBOR_RESULT '+json.dumps(info),flush=True)
    sys.exit(0 if info['success'] else 1)

if __name__=='__main__':
    run()
