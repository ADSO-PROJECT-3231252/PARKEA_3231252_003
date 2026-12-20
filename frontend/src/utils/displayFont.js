// #506: the title of the admin home breaks its words only while Barlow
// Condensed has not loaded. Below 400 px the title uses the weight 600 and
// from 400 px the 700, so the class waits for both.
export function markDisplayFontReady(root = document.documentElement, fonts = document.fonts) {
    if (!fonts?.load) return Promise.resolve(false);

    return Promise.all(
        ['600', '700'].map((weight) =>
            fonts.load(`${weight} 1em "Barlow Condensed"`),
        ),
    )
        .then((loaded) => {
            const ready = loaded.every((faces) => faces.length > 0);

            if (ready) root.classList.add('display-font-ready');

            return ready;
        })
        .catch(() => false);
}

// #506: the six navigation links of the super administrator use
// Barlow 500. Wider fallback fonts need the mobile menu near 1024 px.
export function markHeaderFontReady(root = document.documentElement, fonts = document.fonts) {
    if (!fonts?.load) return Promise.resolve(false);

    return fonts.load('500 1em "Barlow"')
        .then((faces) => {
            const ready = faces.length > 0;

            if (ready) root.classList.add('header-font-ready');

            return ready;
        })
        .catch(() => false);
}
