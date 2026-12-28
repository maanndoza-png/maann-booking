// Remembers the affiliate code from a ?ref=CODE link for 90 days. The first code wins, as in Lighthouse.
(function () {
  var KEY = 'affiliate', DAYS = 90;
  function saved() { try { var v = JSON.parse(localStorage.getItem(KEY)); return v && v.until > Date.now() ? v.code : ''; } catch (e) { return ''; } }
  var code = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{2,30}$/.test(code)) code = '';
  if (code && !saved()) { try { localStorage.setItem(KEY, JSON.stringify({ code: code, until: Date.now() + DAYS * 864e5 })); } catch (e) { } }
  window.affiliateCode = function () { return saved() || code; };
})();
