"""Read-only process-tree CPU/RAM sampling; Windows stdlib, no psutil dependency."""
import ctypes as c
from ctypes import wintypes as w
import json, os, sys, time
root_pid, output, stop = int(sys.argv[1]), sys.argv[2], sys.argv[3]
k = c.WinDLL('kernel32', use_last_error=True)
p = c.WinDLL('psapi', use_last_error=True)
class Entry(c.Structure):
    _fields_=[('size',w.DWORD),('usage',w.DWORD),('pid',w.DWORD),('heap',c.c_size_t),('module',w.DWORD),('threads',w.DWORD),('parent',w.DWORD),('priority',w.LONG),('flags',w.DWORD),('name',w.WCHAR*260)]
class Memory(c.Structure):
    _fields_=[('cb',w.DWORD),('faults',w.DWORD),('peakWorkingSet',c.c_size_t),('workingSet',c.c_size_t),('peakPaged',c.c_size_t),('paged',c.c_size_t),('peakNonPaged',c.c_size_t),('nonPaged',c.c_size_t),('pagefile',c.c_size_t),('peakPagefile',c.c_size_t),('private',c.c_size_t)]
class FileTime(c.Structure):
    _fields_=[('low',w.DWORD),('high',w.DWORD)]
k.CreateToolhelp32Snapshot.restype=w.HANDLE
k.CreateToolhelp32Snapshot.argtypes=[w.DWORD,w.DWORD]
k.Process32FirstW.argtypes=[w.HANDLE,c.POINTER(Entry)]
k.Process32NextW.argtypes=[w.HANDLE,c.POINTER(Entry)]
k.OpenProcess.restype=w.HANDLE
k.OpenProcess.argtypes=[w.DWORD,w.BOOL,w.DWORD]
k.CloseHandle.argtypes=[w.HANDLE]
k.GetProcessTimes.argtypes=[w.HANDLE,c.POINTER(FileTime),c.POINTER(FileTime),c.POINTER(FileTime),c.POINTER(FileTime)]
p.GetProcessMemoryInfo.argtypes=[w.HANDLE,c.POINTER(Memory),w.DWORD]
def tree():
    snapshot=k.CreateToolhelp32Snapshot(2,0); entry=Entry();entry.size=c.sizeof(entry); rows={}
    try:
        ok=k.Process32FirstW(snapshot,c.byref(entry))
        while ok:
            rows[entry.pid]=(entry.parent,entry.name)
            ok=k.Process32NextW(snapshot,c.byref(entry))
    finally:k.CloseHandle(snapshot)
    found={root_pid}; changed=True
    while changed:
        changed=False
        for pid,(parent,name) in rows.items():
            if parent in found and pid not in found:found.add(pid);changed=True
    found.discard(os.getpid())
    return [(pid,rows[pid][1]) for pid in found if pid in rows]
samples=[]; peak_by_pid={}; cpu_by_pid={}
while not os.path.exists(stop):
    at=time.time()*1000; rss=private=0; processes=[]
    for pid,name in tree():
        handle=k.OpenProcess(0x1000|0x10,False,pid)
        if not handle:continue
        try:
            memory=Memory();memory.cb=c.sizeof(memory)
            if p.GetProcessMemoryInfo(handle,c.byref(memory),memory.cb):
                rss+=memory.workingSet;private+=memory.private
                peak_by_pid[pid]=max(peak_by_pid.get(pid,0),memory.peakWorkingSet)
            created,exited,kernel,user=FileTime(),FileTime(),FileTime(),FileTime()
            if k.GetProcessTimes(handle,c.byref(created),c.byref(exited),c.byref(kernel),c.byref(user)):
                cpu_by_pid[pid]=((kernel.high<<32)+kernel.low+(user.high<<32)+user.low)/10000000
            processes.append({'pid':pid,'name':name,'rss':memory.workingSet,'private':memory.private})
        finally:k.CloseHandle(handle)
    samples.append({'atMs':at,'rss':rss,'private':private,'cpuSeconds':sum(cpu_by_pid.values()),'processes':processes})
    if not any(pid==root_pid for pid,name in tree()):break
    time.sleep(.25)
with open(output,'w',encoding='utf-8') as f:json.dump({'samplingMilliseconds':250,'rootPid':root_pid,'samples':samples,'peakWorkingSetByPid':peak_by_pid,'scope':'Summed process working sets and private committed bytes for Node, native helpers and child shells; monitor excluded. Shared pages may be counted in multiple process working sets.'},f)
