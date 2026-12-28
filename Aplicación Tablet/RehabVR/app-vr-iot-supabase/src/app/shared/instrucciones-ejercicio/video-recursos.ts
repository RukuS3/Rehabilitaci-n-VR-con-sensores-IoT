/** Detiene el decoder y cancela la lectura del archivo antes de retirar el nodo. */
export function liberarVideo(video?: HTMLVideoElement): void {
  if (!video || !video.hasAttribute('src')) return;
  video.pause();
  video.removeAttribute('src');
  video.load();
}
