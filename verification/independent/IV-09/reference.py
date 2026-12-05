"""IV-09: 標準ライブラリのみ。比例減衰の2相対モードの閉形式。"""
import math, json
from pathlib import Path
B,A,S=0.43,1.2,3.16
k,j=60000.,120000.
a=k*(1/A+1/B); b=j/A; c=k/A; d=j*(1/A+1/S)
lams=[(a+d-math.sqrt((a-d)**2+4*b*c))/2,(a+d+math.sqrt((a-d)**2+4*b*c))/2]
r=[(l-a)/b for l in lams]
alpha=[25*r[1]/(r[1]-r[0]),-25*r[0]/(r[1]-r[0])]
def bisect(f,lo,hi):
 for _ in range(65):
  mid=(lo+hi)/2
  if f(lo)*f(mid)<=0:hi=mid
  else:lo=mid
 return (lo+hi)/2

def run(beta):
 def state(t):
  ds=hs=dd=hd=id_=ih=0.
  for l,rr,v in zip(lams,r,alpha):
   z=beta*l/2; w=math.sqrt(l-z*z); e=math.exp(-z*t)
   y=v*e*math.sin(w*t)/w
   yd=v*e*(math.cos(w*t)-z*math.sin(w*t)/w)
   iy=v/l*(1-e*(math.cos(w*t)+z*math.sin(w*t)/w))
   ds+=y; hs+=rr*y; dd+=yd; hd+=rr*yd; id_+=iy; ih+=rr*iy
  return ds,hs,dd,hd,id_,ih
 def raw(t):
  q=state(t);return k*(q[0]+beta*q[2])
 step=1e-6; old=step
 while raw(old+step)>0 and state(old+step)[0]>0:old+=step
 tc=bisect(raw if raw(old+step)<=0 else lambda t:state(t)[0],old,old+step)
 extrema=[0.,tc]; t=step
 while t<tc:
  if state(t-step)[3]*state(t)[3]<0:extrema.append(bisect(lambda x:state(x)[3],t-step,t))
  t+=step
 q=state(tc); impulse=k*(q[4]+beta*q[0]); ji=j*(q[5]+beta*q[1])
 return dict(beta=beta,tc_s=tc,separating_relative_m_s=-q[2],ball_velocity_m_s=impulse/B,foot_velocity_m_s=25-(impulse+ji)/A,shank_velocity_m_s=25+ji/S,max_abs_gap_m=max(abs(state(t)[1]) for t in extrema),end_compression_m=q[0],end_reason='separation' if beta==0 else 'force-zero')
result=dict(parameters=dict(mB=B,mA=A,mS=S,k=k,kJ=j,initial_velocity=[0,25,25]),eigenvalues_s2=lams,mode_gap_ratios=r,mode_initial_derivatives=alpha,cases=[run(0),run(.0001)])
print(json.dumps(result,indent=2))
