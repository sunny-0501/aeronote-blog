const root = document.documentElement;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const revealSelectors = [
  '.journal-section > .section-heading',
  '.journal-section > .journal-intro',
  '.journal-section > .journal-toolbar',
  '.article-card',
  '.hangar-copy',
  '.aircraft-dossier',
  '.window-note__image',
  '.window-note__copy',
  '.dispatch-section > *',
  '.page-heading',
  '.archive-row',
  '.post-header',
  '.post-cover',
  '.post-aside',
  '.post-navigation',
  '.about-layout > *',
  '.legacy-notice',
  '.rss-box',
  '.link-list > a',
  '.legacy-gallery figure'
];
const targets = [...new Set(revealSelectors.flatMap(selector => [...document.querySelectorAll(selector)]))];

if (targets.length && 'IntersectionObserver' in window) {
  targets.forEach(element => {
    element.dataset.reveal = '';
    const siblings = element.parentElement ? [...element.parentElement.children] : [];
    const position = Math.max(0, siblings.indexOf(element));
    element.style.setProperty('--reveal-delay', `${Math.min(position, 5) * 65}ms`);
  });

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-revealed');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });

  function syncMotion() {
    const enabled = root.dataset.motion !== 'off' && !reducedMotion.matches;
    root.classList.toggle('motion-enhanced', enabled);
    if (!enabled) {
      targets.forEach(element => {
        element.classList.add('is-revealed');
        observer.unobserve(element);
      });
      return;
    }
    targets.forEach(element => {
      element.classList.remove('is-revealed');
      observer.observe(element);
    });
  }

  syncMotion();
  new MutationObserver(syncMotion).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
  reducedMotion.addEventListener('change', syncMotion);
} else {
  targets.forEach(element => element.classList.add('is-revealed'));
}

// A little instrument parallax; RAF keeps the page calm on slower devices.
const hero = document.querySelector('.flight-hero');
if (hero && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  let frame = 0;
  hero.addEventListener('pointermove', event => {
    if (root.dataset.motion === 'off' || reducedMotion.matches || event.pointerType !== 'mouse') return;
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const bounds = hero.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - 0.5;
      const y = (event.clientY - bounds.top) / bounds.height - 0.5;
      hero.style.setProperty('--orbit-x', `${-x * 10}px`);
      hero.style.setProperty('--orbit-y', `${-y * 8}px`);
      frame = 0;
    });
  }, { passive: true });
  hero.addEventListener('pointerleave', () => {
    hero.style.removeProperty('--orbit-x');
    hero.style.removeProperty('--orbit-y');
  }, { passive: true });
}
const siteNavigation = document.querySelector('.site-nav');
if (siteNavigation && document.body.classList.contains('home-page')) {
  const links = [...siteNavigation.querySelectorAll('a')];
  const sections = [
    { element: document.querySelector('.flight-hero'), link: links.find(link => !link.dataset.navSection) },
    { element: document.querySelector('#journal'), link: links.find(link => link.dataset.navSection === 'journal') },
    { element: document.querySelector('#hangar'), link: links.find(link => link.dataset.navSection === 'hangar') }
  ].filter(section => section.element && section.link);

  function syncCurrentSection() {
    const focusLine = Math.min(innerHeight * 0.34, 320);
    const active = sections.find(section => {
      const bounds = section.element.getBoundingClientRect();
      return bounds.top <= focusLine && bounds.bottom > focusLine;
    }) || sections.reduce((closest, section) => {
      const distance = Math.abs(section.element.getBoundingClientRect().top - focusLine);
      return distance < closest.distance ? { section, distance } : closest;
    }, { section: sections[0], distance: Infinity }).section;

    links.forEach(link => {
      const current = link === active.link;
      if (link.classList.contains('is-current') !== current) link.classList.toggle('is-current', current);
      const ariaCurrent = current ? (link.dataset.navSection ? 'location' : 'page') : null;
      if (link.getAttribute('aria-current') !== ariaCurrent) {
        if (ariaCurrent) link.setAttribute('aria-current', ariaCurrent);
        else link.removeAttribute('aria-current');
      }
    });
  }

  syncCurrentSection();
  addEventListener('scroll', syncCurrentSection, { passive: true });
  addEventListener('resize', syncCurrentSection, { passive: true });
  new MutationObserver(syncCurrentSection).observe(siteNavigation, { subtree: true, attributes: true, attributeFilter: ['class'] });
}
