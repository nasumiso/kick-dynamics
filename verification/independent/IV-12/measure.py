"""Independent support and triangle-ray measurement; run with downloaded Zenodo zip.
Requires numpy/scipy in an existing analysis environment. All lengths in mm.
"""
import sys
import struct
import zipfile
import numpy as np
from scipy.spatial import ConvexHull
from scipy.optimize import least_squares

Q = np.array([[-25, 17, 22], [-11, 31, -17], [-11, -32, -17],
              [96, 28, 22], [96, -32, 22]], dtype=float)
LREF = 258.
ANGLES = np.deg2rad(np.arange(-90, 91, 15))
DIRECTIONS = np.column_stack((np.zeros(len(ANGLES)), np.sin(ANGLES), np.cos(ANGLES)))
STATIONS = LREF * (np.arange(.44, .77, .04) - .4415)
PARTS = [(50, 0), (60, 0), (70, 0), (60, 45), (70, 45), (50, 80), (60, 80), (60, -60)]


def read_stl(data):
    count, = struct.unpack_from('<I', data, 80)
    dtype = np.dtype([('normal', '<f4', (3,)), ('vertices', '<f4', (3, 3)), ('attribute', '<u2')])
    return np.frombuffer(data, offset=84, dtype=dtype, count=count)['vertices'].reshape(-1, 3).astype(float)


def align(points):
    length = np.ptp(points[:, 0])
    points = points.copy()
    points[:, 0] -= points[:, 0].min()
    # Midpoints of heel and forefoot width; linear axis in the original horizontal plane.
    mids = []
    for fraction in (.10, .75):
        section = points[np.abs(points[:, 0] - fraction * length) < 3]
        mids.append((section[:, 1].min() + section[:, 1].max()) / 2)
    points[:, 1] -= mids[0] + (points[:, 0] / length - .10) * (mids[1] - mids[0]) / .65
    # Anatomical medial side inferred from the longest toe. Reflect if needed.
    if np.median(points[points[:, 0] > .97 * length, 1]) < 0:
        points[:, 1] *= -1
    points[:, 2] -= points[:, 2].min()
    points *= LREF / length
    points[:, 0] -= .4415 * LREF
    points[:, 2] -= 33  # nominal bottom of model Q+r0, common vertical origin
    return length, points


def section_support(points):
    values = []
    for x in STATIONS:
        section = points[np.abs(points[:, 0] - x) < 2]
        values.append(np.max(section @ DIRECTIONS.T, axis=0))
    return np.array(values)


def model_planes(q, r, n=2048):
    # Outer approximation to Minkowski sum from sampled supporting planes.
    i = np.arange(n) + .5
    z = 1 - 2*i/n
    angle = i * np.pi * (3-np.sqrt(5))
    dirs = np.column_stack((np.sqrt(1-z*z)*np.cos(angle), np.sqrt(1-z*z)*np.sin(angle), z))
    dirs = np.vstack((dirs, DIRECTIONS, np.eye(3), -np.eye(3), ConvexHull(q).equations[:, :3]))
    return np.column_stack((dirs, -(np.max(dirs @ q.T, axis=1)+r)))


def model_support(q, r):
    # Solve the support of each capsule slice by maximizing over the convex hull
    # edges and vertices. Interior candidates at a given longitudinal coordinate
    # are convex combinations; a 1-D support search through the hull slices suffices.
    x = np.linspace(q[:,0].min(), q[:,0].max(), 350)
    values = np.full((len(x), len(DIRECTIONS)), -np.inf)
    for i in range(len(q)):
        for j in range(i+1,len(q)):
            a,b=q[i],q[j]
            if a[0] == b[0]:
                continue
            t=(x-a[0])/(b[0]-a[0]); valid=(t>=0)&(t<=1)
            y=(a+(b-a)*t[valid,None]) @ DIRECTIONS.T
            values[valid]=np.maximum(values[valid],y)
    result=[]
    for station in STATIONS:
        valid=np.abs(x-station)<=r
        result.append(np.max(values[valid]+np.sqrt(np.maximum(0,r*r-(x[valid]-station)**2))[:,None],axis=0))
    return np.array(result)


def clip_planes(planes):
    lo,hi=LREF*(np.array([.42,.80])-.4415)
    return np.vstack((planes,[1,0,0,-hi],[-1,0,0,lo]))


def area(planes, point, normal, h, step):
    # Ray intervals through convex solid, intersected with sphere interval.
    center=point+(110-h)*normal
    b=np.array([1.,0,0]); c=np.cross(normal,b)
    ticks=np.arange(-110+step/2,110,step)
    gx,gy=np.meshgrid(ticks,ticks)
    inside=gx*gx+gy*gy<110**2
    xy=np.column_stack((gx[inside],gy[inside]))
    half=np.sqrt(110**2-np.sum(xy**2,axis=1))
    n=planes[:,:3]; den=n@normal
    total=0
    for start in range(0,len(xy),256):
        sl=slice(start,start+256); q=xy[sl]
        origin=center+q[:,0,None]*b+q[:,1,None]*c
        rhs=-(origin@n.T+planes[:,3]); pos=den>1e-10; neg=den<-1e-10; zero=~(pos|neg)
        upper=np.minimum(half[sl],np.min(rhs[:,pos]/den[pos],axis=1))
        lower=np.maximum(-half[sl],np.max(rhs[:,neg]/den[neg],axis=1))
        valid=np.all(rhs[:,zero]>=0,axis=1)
        total+=np.count_nonzero(valid&(lower<=upper))
    return total*step**2/100


def mesh_area(triangles, point, normal, h, step):
    """Projected area by explicit triangle-ray intersections and interval parity."""
    center = point + (110-h)*normal
    transverse = np.cross(normal, [1.,0,0])
    basis = np.array([[1.,0,0], transverse, normal])
    coordinates = (triangles-center) @ basis.T
    # Cell midpoints are on the identical lattice used for the model.
    ticks = np.arange(-110+step/2,110,step)
    n = len(ticks)
    low = np.ceil((coordinates[:,:,:2].min(axis=1)-ticks[0])/step).astype(int)
    high = np.floor((coordinates[:,:,:2].max(axis=1)-ticks[0])/step).astype(int)
    low = np.maximum(low,0); high=np.minimum(high,n-1)
    valid = np.all(low<=high,axis=1)
    t=coordinates[valid]; low=low[valid]; high=high[valid]
    u=t[:,1]-t[:,0]; v=t[:,2]-t[:,0]
    determinant=u[:,0]*v[:,1]-u[:,1]*v[:,0]
    valid=np.abs(determinant)>1e-10
    t,u,v,determinant,low,high=[a[valid] for a in (t,u,v,determinant,low,high)]
    ids=[]; depths=[]
    for di in range(np.max(high[:,0]-low[:,0])+1):
        for dj in range(np.max(high[:,1]-low[:,1])+1):
            index=np.flatnonzero((low[:,0]+di<=high[:,0])&(low[:,1]+dj<=high[:,1]))
            if not len(index):continue
            ii=low[index,0]+di; jj=low[index,1]+dj
            dx=ticks[ii]-t[index,0,0];dy=ticks[jj]-t[index,0,1]
            alpha=(dx*v[index,1]-dy*v[index,0])/determinant[index]
            beta=(u[index,0]*dy-u[index,1]*dx)/determinant[index]
            good=(alpha>=0)&(beta>=0)&(alpha+beta<=1)&(ticks[ii]**2+ticks[jj]**2<110**2)
            world_x=center[0]+ticks[ii]
            good &= (world_x>=LREF*(.42-.4415))&(world_x<=LREF*(.80-.4415))
            ids.extend((ii[good]*n+jj[good]).tolist())
            depths.extend((t[index,0,2]+alpha*u[index,2]+beta*v[index,2])[good].tolist())
    if not ids:return 0.,0
    order=np.lexsort((depths,ids)); ids=np.array(ids)[order]; depths=np.array(depths)[order]
    starts=np.r_[0,np.flatnonzero(np.diff(ids))+1,len(ids)]
    count=0; odd=0
    for start,end in zip(starts[:-1],starts[1:]):
        values=depths[start:end];values=values[np.r_[True,np.diff(values)>1e-7]]
        if len(values)%2:
            odd+=1;continue
        i,j=divmod(ids[start],n); half=np.sqrt(110**2-ticks[i]**2-ticks[j]**2)
        if np.any((values[::2]<=half)&(values[1::2]>=-half)):count+=1
    return count*step**2/100,odd


def table(points, step):
    rows=[]; odd=0
    for percent,deg in PARTS:
        x=LREF*(percent/100-.4415)
        a=np.deg2rad(deg); normal=np.array([0,np.sin(a),np.cos(a)])
        section=points[np.abs(points[:,0]-x)<2]
        point=section[np.argmax(section@normal)].copy();point[0]=x
        cells=[mesh_area(points.reshape(-1,3,3),point,normal,h,step) for h in (20,40,60)]
        odd+=sum(c[1] for c in cells)
        rows.append([c[0] for c in cells])
    return np.array(rows),odd


def main():
    scans=[]; lengths=[]
    with zipfile.ZipFile(sys.argv[1]) as archive:
        for name in sorted(archive.namelist()):
            if name.endswith('.stl') and not name.startswith('__MACOSX'):
                length,points=align(read_stl(archive.read(name)))
                lengths.append(length); scans.append(points)
    observed=np.median([section_support(p) for p in scans],axis=0)
    print('scans, length median',len(scans),np.median(lengths),flush=True)
    for r in (12,16,20):
        predicted=model_support(Q,r)
        # Fit a translation in yz and scale of transverse dimensions.
        # Station locations remain the explicitly specified model hypotheses.
        def transformed(v):
            q=Q.copy();q[:,1]=q[:,1]*v[0]+v[2];q[:,2]=q[:,2]*v[1]+v[3];return q
        fit=least_squares(lambda v:(model_support(transformed(v),r)-observed).ravel(),[1,1,0,0],bounds=([.3,.3,-30,-30],[2,2,30,30]),diff_step=1e-4)
        print('radius',r,'support RMS',np.sqrt(np.mean((predicted-observed)**2)),'fit RMS',np.sqrt(np.mean(fit.fun**2)),'vertices',transformed(fit.x).round(2).tolist(),flush=True)
    # Free individual vertices within a five-vertex topology; the observed
    # supports cannot uniquely identify geometry outside measured stations.
    def vertices(v):
        x0,x1,x2,y0,y1,y2,y3,y4,zt,zb=v
        return np.array([[x0,y0,zt],[x1,y1,zb],[x1,y2,zb],[x2,y3,zt],[x2,y4,zt]])
    initial=[-25,-11,96,17,31,-32,28,-32,22,-17]
    lower=[-50,-24,70,-10,0,-60,0,-60,-10,-40]
    upper=[-15,5,120,45,60,0,60,0,45,0]
    free=least_squares(lambda v:(model_support(vertices(v),16)-observed).ravel(),initial,bounds=(lower,upper),diff_step=.001,max_nfev=100)
    print('free vertices radius 16 RMS',np.sqrt(np.mean(free.fun**2)), 'vertices', vertices(free.x).round(2).tolist(), 'converged',free.success,flush=True)
    results=[]
    # Deterministic subset across the sorted names, distinct from the source's
    # unspecified 17 feet. Intersect actual triangles, without a convex hull.
    for index in np.linspace(0,len(scans)-1,17,dtype=int):
        values,odd=table(scans[index],3)
        results.append(values)
        print('measured scan',index,'odd-intersection rays',odd,flush=True)
    print('scan areas median',np.median(results,axis=0),flush=True)
    print('scan areas 10–90 percentile',np.percentile(results,[10,90],axis=0),flush=True)
    # Anatomical points on model from dense surface samples of the rounded hull.
    for r in (12,16,20):
        planes=clip_planes(model_planes(Q,r,2048)); pts=[]
        for percent,deg in PARTS:
            x=LREF*(percent/100-.4415);a=np.deg2rad(deg);normal=np.array([0,np.sin(a),np.cos(a)])
            from scipy.optimize import linprog
            opt=linprog(-normal,A_ub=planes[:,:3],b_ub=-planes[:,3],bounds=[(x,x),(None,None),(None,None)],method='highs')
            pts.append(opt.x)
        for step in (3,1.5) if r==16 else (3,):
            print('model radius',r,'step',step,'areas',np.array([[area(planes,p,np.array([0,np.sin(np.deg2rad(deg)),np.cos(np.deg2rad(deg))]),h,step) for h in (20,40,60)] for p,(_,deg) in zip(pts,PARTS)]),flush=True)
    fine,odd=table(scans[len(scans)//2],1.5)
    coarse,_=table(scans[len(scans)//2],3)
    print('mid scan refinement max abs cm2',np.max(np.abs(fine-coarse)),'odd',odd,flush=True)


if __name__=='__main__':
    main()
