(() => {
  const marker = '__deddyBinanceFetchProxyInstalled';
  if (typeof window === 'undefined' || window[marker]) return;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const requestUrl =
      input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;

    let parsedUrl;
    try {
      parsedUrl = new URL(requestUrl, window.location.href);
    } catch {
      return nativeFetch(input, init);
    }

    let proxyPrefix = null;
    if (
      (parsedUrl.hostname === 'api.binance.com' ||
        parsedUrl.hostname === 'api.binance.us') &&
      parsedUrl.pathname.startsWith('/api/v3/')
    ) {
      proxyPrefix = '/api/market/spot';
    } else if (
      parsedUrl.hostname === 'fapi.binance.com' &&
      parsedUrl.pathname.startsWith('/fapi/v1/')
    ) {
      proxyPrefix = '/api/market/futures';
    }

    if (!proxyPrefix) return nativeFetch(input, init);

    const proxyUrl = new URL(
      proxyPrefix + parsedUrl.pathname + parsedUrl.search,
      window.location.origin,
    );

    if (input instanceof Request) {
      return nativeFetch(new Request(proxyUrl, input), init);
    }
    return nativeFetch(proxyUrl, init);
  };

  window[marker] = true;
})();
