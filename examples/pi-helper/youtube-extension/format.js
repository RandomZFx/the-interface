// Runs inside YouTube before its player does. The Pi 4 has a chip for H.264 and none for AV1 or
// VP9, which YouTube would otherwise choose, so those (and 60 pictures a second) are turned down.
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
})();
