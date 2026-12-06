import './site.css';

const btn = document.querySelector<HTMLButtonElement>('.menu-btn');
const nav = document.querySelector<HTMLElement>('.site-nav');
btn?.addEventListener('click', () => {
  const open = nav?.classList.toggle('open') ?? false;
  btn.setAttribute('aria-expanded', String(open));
});
