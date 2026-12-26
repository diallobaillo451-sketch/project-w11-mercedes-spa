import { marks } from './marks.ts'
import { outlines } from './outlines.ts'
// Compact monograms for teams without a path in Simple Icons.
const crest:Record<string,string>={
  williams:'M0 5h4.5l2 9L10 5h4l3.5 9 2-9H24l-4.1 14h-4.5L12 10l-3.4 9H4.1Z',
  haas:'M6 4h5L9 10h6l2-6h5l-5 16h-5l2-6H8l-2 6H1Z',
  alphatauri:'M0 20 7 4h4l7 16h-4.8L9 9l-2.2 6H10l1.5 3H5.4l-.9 2Zm13-16h11v4h-3v12h-2L17 15V8h-2Z',
  racingpoint:'M1 7h15l-1.6 2H0zm3 3h8l-2 2H3zm9 0 3-3h4q6 0 2 5l-5 5h-5l6-6h-3l-6 6H4z',
}
export function emblem(team:string) {
  const ink=({ferrari:'#ffe33d',mclaren:'#ff922c',renault:'#ffdd35',haas:'#ff5149',racingpoint:'#ffabd7',redbull:'#ff4860'} as Record<string,string>)[team]??'#f7fbff'
  return `<span class="team-mark tm-${team}" aria-hidden="true" style="--ink:${ink}"><svg viewBox="0 0 24 24" fill="currentColor"><path d="${marks[team]??crest[team]??marks.mercedes}"/></svg></span>`
}
export function outline(id:string) {
  const a=outlines[id]
  if(!a)return ''
  const [w,height,path]=a
  return `<svg class="layout-map" viewBox="-10 -10 ${w+20} ${height+20}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path stroke-width="5" d="${path}"/><path stroke-width="8" stroke="var(--a-tint)" stroke-dasharray="14 1500" d="${path}"/></svg>`
}
export const wordmark=`<svg class="wordmark" viewBox="0 0 158 40" fill="currentColor" aria-label="W11" role="img"><path d="M1 4h12l3 22L33 4h12l2 22L64 4h14L51 36H37l-2-19-15 19H6Z"/><path fill="var(--a-tint)" d="M82 4h19L89 36H76l9-23H74zm26 0h19l-12 32h-13l9-23h-11Z"/><path fill="var(--a-tint)" opacity=".55" d="M133 4h5l-12 32h-5Z"/><path fill="var(--a-tint)" opacity=".24" d="M144 4h5l-12 32h-5Z"/></svg>`
