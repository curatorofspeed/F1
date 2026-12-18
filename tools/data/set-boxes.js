/* Box art for the set pages and /sets: /img/sets/<slug>.webp (Topps' product images, taken from
   Drew's set-page mockup, Dec 17 2026). Each entry places the box on its colour panel:
     size  — height as a share of the panel's height
     ox/oy — the box's centre within the panel
     shape — an outline (CSS clip-path) for the boxes whose image has a white background rather
             than a transparent one, so only the box shows; the transparent ones need none.
   Values are the mockup's own. A set without an entry (2025 Lights Out) keeps its top-sale photo.
   generate_sets_pages.js reads this; sets/market.js draws the box (boxArt). */
module.exports = {
  '2026-topps-composite-f1':          { size: '104%', ox: '50%', oy: '53%' },
  '2026-topps-carbon-f1':             { size: '100%', ox: '50%', oy: '51%' },
  '2026-topps-chrome-sapphire-f1':    { size: '103%', ox: '51%', oy: '51%' },
  '2026-topps-chrome-f1':             { size: '82%',  ox: '49%', oy: '50%' },
  '2025-topps-chrome-logofractor-f1': { size: '80%',  ox: '51%', oy: '50%', shape: 'polygon(9.4% 9.7%,17.1% 5.3%,89.2% 11%,89.2% 88.9%,17.1% 94.6%,9.4% 90%)' },
  '2025-topps-chrome-sapphire-f1':    { size: '98%',  ox: '50%', oy: '51%', shape: 'polygon(13.2% 19.4%,23.5% 13.9%,87.4% 18.7%,87.4% 81.4%,23.7% 86.1%,13.2% 80.5%)' },
  '2025-topps-chrome-f1':             { size: '83%',  ox: '48.5%', oy: '50%' },
  '2025-topps-dynasty-f1':            { size: '102%', ox: '50%', oy: '53%', shape: 'polygon(6.6% 20%,11.4% 17%,89.5% 22.3%,89.5% 77.6%,11.3% 83.1%,6.6% 80.2%)' },
  '2024-topps-chrome-sapphire-f1':    { size: '80%',  ox: '50%', oy: '50%' },
  '2024-topps-dynasty-f1':            { size: '96%',  ox: '50%', oy: '54%', shape: 'polygon(4.3% 17%,13.5% 14.5%,95.7% 19.4%,95.7% 80%,13.5% 84.8%,4.2% 82.2%)' },
  '2024-topps-chrome-f1':             { size: '84%',  ox: '54%', oy: '50%', shape: 'polygon(20.7% 6.3%,52.1% 4.8%,52.5% 30.5%,55.8% 30.5%,55.8% 57.9%,75% 73%,81.4% 82%,81.4% 89.2%,40.1% 96%,20.1% 69.7%,18.7% 36.2%,21.3% 35.9%)' },
  '2023-topps-chrome-f1':             { size: '92%',  ox: '50%', oy: '50%' },
  '2023-topps-dynasty-f1':            { size: '87%',  ox: '50%', oy: '53%', shape: 'polygon(3.4% 14.2%,13.3% 11.3%,97.1% 16.7%,97% 80.7%,91.6% 89.2%,3.7% 75.4%)' },
  '2023-topps-chrome-sapphire-f1':    { size: '79%',  ox: '50%', oy: '50%' },
  '2022-topps-dynasty-f1':            { size: '87%',  ox: '50%', oy: '53%', shape: 'polygon(3.3% 14.2%,13.2% 11.3%,97% 16.7%,97% 80.8%,91.6% 89.6%,3.6% 75.5%)' },
  '2022-topps-chrome-sapphire-f1':    { size: '80%',  ox: '50%', oy: '50%' },
  '2022-topps-chrome-f1':             { size: '86%',  ox: '53%', oy: '49%', shape: 'polygon(21.2% 6.4%,52% 5.1%,52.4% 30.7%,55.4% 30.5%,55.4% 56.5%,77.5% 77.7%,81.2% 81%,80.8% 88.6%,40.2% 94.9%,20.3% 68.6%,18.7% 34.7%,22% 34.5%)' },
  '2021-topps-chrome-sapphire-f1':    { size: '79%',  ox: '50%', oy: '50%' },
  '2021-topps-chrome-f1':             { size: '86%',  ox: '46%', oy: '50%' },
  '2021-topps-dynasty-f1':            { size: '67%',  ox: '50%', oy: '54%', shape: 'polygon(1% 2%,98.5% 2%,98.2% 97.5%,1% 97.5%)' },
  '2020-topps-chrome-sapphire-f1':    { size: '100%', ox: '50%', oy: '68%', shape: 'polygon(1.4% 8.8%,63.4% 1.3%,99% 9.2%,95.7% 52.7%,27.6% 68.2%,2.7% 51.5%)' },
  '2020-topps-chrome-f1':             { size: '88%',  ox: '52%', oy: '50%', shape: 'polygon(21.6% 7%,52.1% 5.7%,52.5% 30.7%,55.5% 30.7%,55.5% 56.6%,77.2% 77.7%,81.1% 81.2%,80.9% 88.8%,40.3% 94.6%,20.6% 68.4%,18.9% 34.9%,22.3% 34.4%)' }
};
