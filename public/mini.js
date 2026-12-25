import { createPlayer, mountNowPlaying } from './shared.js';

const app = (window.opener ?? window.parent).senandung;
if (!app?.track()) location.replace('/');
else {
  const { at, resume } = app.start();
  mountNowPlaying(document.body, app);
  app.miniReady(createPlayer(document.querySelector('#player'), app, at, resume));
  window.addEventListener('pagehide', app.miniClosed);
}
