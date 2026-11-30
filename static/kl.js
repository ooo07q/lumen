// A sentence with {0} {1} holes in the chosen language (what goes in the holes is never translated).
window.KL = (s, ...a) => T(s).replace(/\{(\d)\}/g, (_, i) => a[i]);
