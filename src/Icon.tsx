const paths = {
  loop: 'M19 8a8 8 0 0 0-13-2L3 9m0 0V4m0 5h5m-3 7a8 8 0 0 0 13 2l3-3m0 0v5m0-5h-5',
  board: 'M4 4h16v16H4zM9 4v16m6-16v16',
  calendar: 'M5 5h14a1 1 0 0 1 1 1v13H4V6a1 1 0 0 1 1-1Zm-1 5h16M8 3v4m8-4v4',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12 4 4L19 6',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  bolt: 'm13 2-8 12h7l-1 8 8-12h-7l1-8Z',
  trophy: 'M8 3h8v7a4 4 0 0 1-8 0V3Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 3v6m-4 1h8',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  moon: 'M20 15A8 8 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z',
  sun: 'M12 3v2m0 14v2m9-9h-2M5 12H3m15-6 2-2M6 18l-2 2m14-2 2 2M6 6 4 4m12 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  link: 'M13 5h6v6m0-6-8 8m6 0v6H5V7h6',
  edit: 'm5 15-1 5 5-1L20 8l-4-4L5 15Z',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  close: 'm6 6 12 12M6 18 18 6',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  layers: 'm12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={name === 'grip' ? 3 : 1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>;
}
