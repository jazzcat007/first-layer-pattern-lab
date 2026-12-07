const saveInOrca = (() => {
  if (!window.orca?.postMessage || !window.orca?.onMessage) return;
  let waiting, saving = false;
  orca.onMessage(reply => {
    if (!waiting || reply.type !== 'pattern-lab-save' || reply.id !== waiting.id) return;
    waiting.complete(reply.error);
  });

  return async (blob, name) => {
    if (saving) throw Error('Wait for the current download to finish.');
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');

    function send(action, fields = {}) {
      return new Promise((resolve, reject) => {
        const complete = error => {
          clearTimeout(timer);
          waiting = undefined;
          if (error) reject(Error(error));
          else resolve();
        };
        const timer = setTimeout(() => complete('OrcaSlicer did not finish the export. Check its permissions and your Downloads folder.'), 60000);
        waiting = {id, complete};
        try {
          orca.postMessage({type: 'pattern-lab-save', id, action, ...fields});
        } catch {
          complete('OrcaSlicer could not receive the export.');
        }
      });
    }

    saving = true;
    try {
      await send('begin', {name, size: blob.size});
      const chunkSize = 48 * 1024;
      for (let offset = 0; offset < blob.size; offset += chunkSize) {
        const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
        await send('append', {offset, data: btoa(String.fromCharCode(...bytes))});
      }
      await send('finish');
    } finally {
      saving = false;
    }
  };
})();
