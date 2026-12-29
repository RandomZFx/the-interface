// Runs inside YouTube before its player does. The Pi 4 has a chip for H.264 and none for AV1 or
// VP9, which YouTube would otherwise choose, so those (and 60 pictures a second) are turned down.
// It decodes on the processor (media.py), so each video also starts at 720p at most.
(() => {
  const heavy = (type) => /av01|vp0?9|vp8/i.test(type) || Number(/framerate=(\d+)/i.exec(type)?.[1] ?? 0) > 30;
  const supported = MediaSource.isTypeSupported.bind(MediaSource);
  MediaSource.isTypeSupported = (type) => !heavy(String(type)) && supported(type);
  const canPlay = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (type) { return heavy(String(type)) ? '' : canPlay.call(this, type); };
  const info = navigator.mediaCapabilities?.decodingInfo.bind(navigator.mediaCapabilities);
  if (info) navigator.mediaCapabilities.decodingInfo = async (config) => {
    const answer = await info(config);
    return heavy(config.video?.contentType ?? '') || (config.video?.framerate ?? 0) > 31 ? { ...answer, supported: false, smooth: false, powerEfficient: false } : answer;
  };

  // Without this a full-screen video is often 1080p. Held once as each video starts: a choice made
  // in the player's own menu after that stays. These player calls are YouTube's own, but unpromised.
  const held = new WeakMap();
  const cap = ({ type, target }) => {
    const player = target.closest?.('.html5-video-player');
    if (!player?.setPlaybackQualityRange) return;
    const video = `${player.getVideoData?.().video_id}${player.classList.contains('ad-showing') ? ' ad' : ''}`;
    if (held.get(player) === video) return;
    // "Up to 720p" keeps the lower ones for a slow network, but leaves a sharper picture already playing where it is.
    const sharper = /hd1080|hd1440|hd2160|highres/.test(player.getPlaybackQuality?.() ?? '');
    player.setPlaybackQualityRange(sharper ? 'hd720' : 'tiny', 'hd720');
    if (type === 'playing') held.set(player, video);
  };
  for (const name of ['loadedmetadata', 'playing']) document.addEventListener(name, cap, true);
})();
