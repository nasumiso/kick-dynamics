"""IV-11 独立参照。標準ライブラリのみ。出力は reference-values.md。"""
import math
from pathlib import Path
M, R, P = .43, .11, 88260.
def volume(h, f):
    # 球冠二つの和。仕様の体積多項式とは別経路。
    d = R + f - h
    hb = h * (2*f-h)/(2*d)
    hf = h * (2*R-h)/(2*d)
    return math.pi*(hb*hb*(R-hb/3)+hf*hf*(f-hf/3))
def reference(f, v, m, n):
    target = m*v*v/2
    lo, hi = 0., R
    assert P*volume(hi,f)>target
    for _ in range(100):
        mid = (lo+hi)/2
        if P*volume(mid,f)<target: lo=mid
        else: hi=mid
    H=(lo+hi)/2
    d=R+f-H
    a2=H*(2*R-H)*(2*f-H)*(2*(R+f)-H)/(4*d*d)
    # h=H(1-z²)。端点の極限を解析的に与える。
    def fun(z):
        if z==0: return math.sqrt(2*m*H/(P*math.pi*a2))
        h=H*(1-z*z)
        # 体積差を球冠式の差でなく多項式の割り算で因数分解。
        # V/pi = h²(12Rf-4(R+f)h+h²)/(12(S-h))
        S=R+f
        q=lambda x: 12*R*f*x*x-4*S*x**3+x**4
        # (q(H)(S-h)-q(h)(S-H))/(H-h)
        dq=12*R*f*(H+h)-4*S*(H*H+H*h+h*h)+(H**3+H*H*h+H*h*h+h**3)
        dvdh=math.pi*(dq*(S-H)+q(H))/(12*(S-H)*(S-h))
        return math.sqrt(2*m*H/(P*dvdh))
    total=fun(0)+fun(1)
    total+=sum((4 if i%2 else 2)*fun(i/n) for i in range(1,n))
    return H, 2*total/(3*n)
lines=['# 独立参照値','', 'm_B=0.43 kg、R=0.11 m、ΔP=88260 Pa。有限質量は m_A=1.2 kg（検証用）。c=μ=g=0。', '', '| R_f (m) | 足 | v0 (m/s) | h_max (m) | t_c (s) | N倍増の t_c 差 (s) |','|---:|---|---:|---:|---:|---:|']
for f in [.2,.3,1.]:
 for name,m in [('無限質量',M),('有限質量・並進のみ',M*1.2/(M+1.2))]:
  for v in [1.,5.,10.]:
   h,t=reference(f,v,m,2048)
   _,t2=reference(f,v,m,4096)
   lines.append(f'| {f} | {name} | {v:g} | {h:.12g} | {t2:.12g} | {abs(t2-t):.3g} |')
lines+=['','N は変数変換後の合成 Simpson 分割数。差は収束の観測であり保証誤差ではない。丸めと求根誤差も別途残る。線形近似値は derivation.md の式から得られる。']
Path(__file__).with_name('reference-values.md').write_text('\n'.join(lines)+'\n')
# 代数恒等式と独立体積の照合（実装は参照しない）。
for f in [.2,.3,1.,1e4]:
 for h in [.001,.01,.05,.1]:
  d=R+f-h
  V=math.pi*h*h*(12*R*f-4*(R+f)*h+h*h)/(12*d)
  assert math.isclose(volume(h,f),V,rel_tol=2e-14)
print('独立球冠体積の照合と参照値生成を完了')
