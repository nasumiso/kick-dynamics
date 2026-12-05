"""IV-08 独立計算。Python 標準ライブラリのみ。実装・テストを参照しない。"""
import math
import json
from pathlib import Path
R = .69/(2*math.pi)
k = .69*88260
mb = .43

def closed(m, c, v=25):
    w = math.sqrt(k/m)
    z = c/(2*math.sqrt(k*m))
    b = math.sqrt(1-z*z)
    theta = math.acos(z)
    tm = theta/(w*b)
    tc = 2*tm
    e = math.exp(-z*w*tc)
    dm = v/w*math.exp(-z*w*tm)
    dc = 2*z*v/w*math.sqrt(e)
    return dict(m=m,c=c,zeta=z,tc=tc,e=e,tmax=tm,dmax=dm,dend=dc,
                residual_spring=.5*k*dc*dc,J=m*(1+e)*v,
                samples=[v/(w*b)*math.exp(-z*w*t)*math.sin(w*b*t)
                         for t in [tc*.25,tc*.5,tc*.75]])

def rkstep(y,h,f):
    a=f(y); b=f([v+h*x/2 for v,x in zip(y,a)])
    c=f([v+h*x/2 for v,x in zip(y,b)])
    d=f([v+h*x for v,x in zip(y,c)])
    return [v+h*(aa+2*bb+2*cc+dd)/6 for v,aa,bb,cc,dd in zip(y,a,b,c,d)]

def numerical(m,c,h,literal):
    # y = 接近量, 接近速度, 法線力積, 減衰仕事
    def rhs(y):
        d,v,_,_=y
        raw=k*d+c*v
        # 開始の右極限を使う版と、仕様の δ<=0 を文字どおり使う版を比較
        force=max(raw,0) if (d>0 or not literal) else 0
        return [v,-force/m,force,c*v*v if force>0 else 0]
    def end(y):
        return y[0]<=0 or k*y[0]+c*y[1]<=0
    y=[0.,25.,0.,0.]; t=0.
    while t<.1:
        yn=rkstep(y,h,rhs)
        if end(yn):
            lo=0.; hi=h
            while hi-lo>1e-13:
                mid=(lo+hi)/2
                if end(rkstep(y,mid,rhs)): hi=mid
                else: lo=mid
            yn=rkstep(y,hi,rhs); t+=hi
            return dict(tc=t,e=-yn[1]/25,J=yn[2],energy_residual=
                        .5*m*(yn[1]**2-625)+yn[3]+.5*k*yn[0]**2)
        y=yn; t+=h
    raise RuntimeError('接触が終了しない')

out={'R':R,'k':k,'closed':[],'convergence':[]}
for m in [mb,1.2*mb/(1.2+mb)]:
    for c in [0.,25.5,2*.4*math.sqrt(k*m)]:
        row=closed(m,c)
        row['ball_speed']=row['J']/mb
        row['foot_speed']=25-row['J']/1.2 if m!=mb else 25
        out['closed'].append(row)
    for literal in [False,True]:
        ref=closed(m,25.5)
        for h in [8e-6,4e-6,2e-6,1e-6]:
            row=numerical(m,25.5,h,literal)
            row.update(m=m,h=h,literal_start=literal,
                       tc_error=row['tc']-ref['tc'],e_error=row['e']-ref['e'])
            out['convergence'].append(row)
lo=0.; hi=.7
for _ in range(80):
    z=(lo+hi)/2
    e=math.exp(-2*z*math.acos(z)/math.sqrt(1-z*z))
    if e>.79: lo=z
    else: hi=z
out['c_for_e079']=2*hi*math.sqrt(k*mb)
out['zeta_for_e079']=hi
# 壁、水平法線、初期接線速度 -100、μ=.1 の全滑りの剛体極限。
e=closed(mb,25.5)['e']; J=mb*(1+e)*25
out['sliding_limit']=dict(Jn=J,Jt=.1*J,vBn=J/mb,vBt=.1*J/mb,
    omega=R*.1*J/(.61*mb*R*R),ut_final=-100+(1+1/.61)/mb*.1*J)
Path(__file__).with_name('results.json').write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps(out,indent=2))
