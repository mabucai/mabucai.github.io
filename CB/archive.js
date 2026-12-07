// Blocks contain the original RTX 3060 batch results, not recomputed or interpolated prices.
(() => {
  let small, block, blockNumber;
  async function read(name) {
    const res = await fetch('data/' + name + '.dat');
    if (!res.ok) throw new Error('无法载入归档：' + res.status);
    const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).json();
  }
  window.cbArchive = {
    async ten(i) {
      small ??= read('ten').catch(e => { small = null; throw e; });
      return (await small)[i];
    },
    async market(i) {
      const n = Math.floor(i / 30);
      if (n !== blockNumber) {
        blockNumber = n;
        block = read('market-' + String(n).padStart(2,'0')).catch(e => { blockNumber = null; throw e; });
      }
      return (await block)[i % 30];
    }
  };
})();
