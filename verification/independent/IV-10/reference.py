"""IV-10: 標準ライブラリだけによる保存系の独立参照値。SI 単位。"""
import math

R, P, MB = .11, 88260., .43

def solve(m, v, n):
    energy = m*v*v/2
    if energy >= P*math.pi*R**3*2/3:
        raise ValueError('h_max >= R: 適用範囲外')
    lo, hi = 0., R
    for _ in range(100):
        h = (lo+hi)/2
        if P*math.pi*h*h*(R-h/3) < energy:
            lo = h
        else:
            hi = h
    H = (lo+hi)/2
    # h=H(1-z²)。差 V(H)-V(h) を因数分解して端点の桁落ちを除く。
    def f(z):
        h = H*(1-z*z)
        return 2*math.sqrt(H)/math.sqrt(2*P*math.pi/m*(R*(H+h)-(H*H+H*h+h*h)/3))
    dz=1/n
    integral=dz/3*(f(0)+f(1)+sum((4 if i%2 else 2)*f(i*dz) for i in range(1,n)))
    return H, 2*integral

if __name__ == '__main__':
    print('| m_A (kg) | v0 (m/s) | m (kg) | h_max (m) | t_c (s) | Δt_c参照 (s) |')
    print('|---|---|---|---|---|---|')
    for ma in (math.inf, 1.0): # 1 kg は検証用。物理パラメータの採用ではない。
        m=MB if math.isinf(ma) else MB*ma/(MB+ma)
        for v in (.1, 1., 5., 10., 20., 30.):
            h,t=solve(m,v,4096)
            _,t2=solve(m,v,8192)
            print(f'| {ma} | {v:g} | {m:.12g} | {h:.12g} | {t2:.12g} | {abs(t2-t):.3g} |')
    print('\n全ケース e*=1（保存則）。末列は Simpson 分割倍増の差であり厳密誤差上界ではない。')
