import sys, time, statistics, concurrent.futures, random
sys.path.insert(0, ".")
from http_sweep import req
def burst(port, n, conc, gen):
    cases = [gen(i) for i in range(n)]
    lat = []
    t0 = time.time()
    with concurrent.futures.ThreadPoolExecutor(conc) as ex:
        for b, t in ex.map(lambda c: req(port, *c), cases):
            lat.append(t * 1000)
    lat.sort()
    return "n=%d conc=%d wall=%.2fs p50=%.0fms p95=%.0fms p99=%.0fms max=%.0fms" % (n, conc, time.time() - t0, lat[n // 2], lat[int(n * .95)], lat[int(n * .99)], lat[-1])
gens = {
  "zero-balance, 200 DISTINCT intl numbers (rate scan each)": lambda i: ("+4477009%05d" % (i * 37 % 99999), "9000000", "dialled"),
  "rich company intl (one cached read)": lambda i: ("+4477009%05d" % i, "9000001", "dialled"),
  "zero-balance domestic": lambda i: ("+1646555%04d" % i, "9000000", "dialled"),
}
for name, g in gens.items():
    for port in (19101, 19102):
        print("%-58s port=%d %s" % (name, port, burst(port, 200, 50, g)))
