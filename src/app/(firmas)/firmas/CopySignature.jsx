'use client';

import { useState } from 'react';
import { website } from './signature-data';

export default function CopySignature({ previewId }) {
  const [message, setMessage] = useState('');

  async function copy() {
    const preview = document.getElementById(previewId);
    const fragment = preview.cloneNode(true);

    for (const image of fragment.querySelectorAll('img')) {
      image.src = new URL(image.getAttribute('src'), website).href;
    }

    const html = fragment.innerHTML;
    const plain = preview.innerText.trim();

    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
      setMessage('Firma copiada. Pégala en Outlook.');
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(preview);
      selection.removeAllRanges();
      selection.addRange(range);
      setMessage('Vista previa seleccionada. Pulsa Ctrl+C y pega en Outlook.');
    }
  }

  return (
    <div>
      <button type="button" onClick={copy} aria-describedby={previewId + '-status'}>Copiar firma</button>
      <p className="copy-status" id={previewId + '-status'} role="status">{message}</p>
    </div>
  );
}
