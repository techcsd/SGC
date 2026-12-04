/**
 * Manda un PDF a imprimir sin imprimir la página actual: se abre en un marco oculto y se llama a print().
 * Si el navegador no deja imprimir desde el marco, se abre el PDF en una pestaña para imprimirlo desde allí.
 */
export function imprimirPdf(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const marco = document.createElement('iframe');
  marco.setAttribute('aria-hidden', 'true');
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  marco.onload = () => {
    try {
      marco.contentWindow?.focus();
      marco.contentWindow?.print();
    } catch {
      window.open(url, '_blank');
    }
  };
  marco.src = url;
  document.body.appendChild(marco);
  setTimeout(() => {
    marco.remove();
    URL.revokeObjectURL(url);
  }, 120000);
}
