import type { CircuitId } from '../../core/circuit.ts'
import type { Species } from './botany.ts'

// Art direction, not a census. The source scene supplies positions, density,
// spacing, hedges and forest masses. Limits guard against changes in the assets.
// Selection is positive: several exports classify fences, trackside stands or
// entire mountain panoramas as trees. Never replace those by class.
export interface Habitat {
  cards:RegExp
  mix: [Species,number][]
  height:[number,number]
  crown:[number,number]
  ground:number
  tint:number
  season:number
  grove:number
  understory:string
  limit:number
  render:number
}
function site(cards:RegExp,mix:Habitat['mix'],height:Habitat['height'],crown:Habitat['crown'],ground:number,tint:number,season:number,grove:number,understory:string,limit:number,render:number): Habitat {
  return {cards,mix,height,crown,ground,tint,season,grove,understory,limit,render}
}
export const venues:Record<CircuitId,Habitat>={
  spa:site(/^trees[12]_2022\./,[['spruce',69],['oak',22],['plane',9]],[3,38],[1.7,16],0x526736,0xe0f3ef,.03,79,'Ardennes · fougères et lisières mixtes',34000,1),
  monza:site(/^trees1_(tree8|trees)\./,[['oak',52],['plane',33],['poplar',15]],[5,38],[3,21],0x687439,0xfff6dc,.12,48,'Parc lombard · haies et taillis',12000,.85),
  barcelona:site(/^trees1_MOTOROLA_(45|52)\./,[['stonePine',54],['poplar',28],['oak',18]],[3,28],[1.7,16],0x8c894b,0xffefcf,.18,64,'Vallès · maquis sec',12000,.84),
  sepang:site(/^Sepang691Mtl_21$/,[['palm',91],['rainTree',9]],[5,30],[3,15],0x54762f,0xebffd5,0,42,'Selangor · haies tropicales',2400,.77),
  silverstone:site(/^trees1_2022\./,[['oak',55],['plane',28],['poplar',17]],[4,28],[2,16],0x6e803c,0xeffadc,.025,67,'Midlands · haies champêtres',4500,.8),
  marina:site(/^11001Mtl_13$/,[['rainTree',51],['palm',38],['gum',11]],[4,33],[2,18],0x467445,0xe8ffea,0,45,'Baie · plantations urbaines',1700,.7),
  redbull:site(/^Acuredbullring1051Mtl\.003_30$/,[['spruce',73],['oak',16],['poplar',11]],[4,37],[2,15],0x607a35,0xe6f5ee,.035,83,'Styrie · pré alpin et sous-bois',6500,.88),
  bahrain:site(/^Material_41\.001_17$/,[['palm',79],['gum',21]],[3,20],[2,12],0x9b924d,0xffeece,.2,36,'Sakhir · îlots irrigués',1200,.65),
  hungaroring:site(/^drs_floor_a_01\.001_77$/,[['oak',53],['poplar',26],['plane',21]],[5,32],[2,18],0x828344,0xfff1d0,.18,58,'Mogyoród · taillis de colline',3300,.75),
  interlagos:site(/^trees1_9[89]\./,[['gum',46],['rainTree',34],['palm',20]],[3,29],[2,16],0x537a39,0xedffdf,.03,46,'São Paulo · lisières humides',4200,.8),
  imola:site(/^(it_pines|trees_new2\.001)/,[['stonePine',43],['plane',31],['poplar',26]],[3,33],[2,18],0x748039,0xfff5dc,.08,63,'Santerno · taillis riverains',23000,.94),
  albertpark:site(/^PAT_rolex\.004_6[67]$/,[['gum',61],['plane',29],['palm',10]],[4,33],[2,19],0x798550,0xe6f7ee,.08,52,'Melbourne · jardins du lac',4100,.77),
  nurburgring:site(/^(trees_new|trees1|pines1|tree[245])\./,[['spruce',74],['oak',17],['plane',9]],[3,35],[1.6,16],0x587035,0xd8f0ed,.045,95,'Eifel · forêt mixte',26000,1),
  shanghai:site(/^advert_side_a_2[567]$/,[['plane',56],['poplar',29],['gum',15]],[5,25],[2,15],0x687941,0xeef9dc,.05,47,'Jiading · écrans végétaux',950,.66),
  yas:site(/^tentrail_70$/,[['palm',100]],[6,19],[3,10],0x918946,0xffefcc,.17,35,'Île de Yas · dattiers et gazons irrigués',350,.58),
  magnycours:site(/^TYREWALLD1\.004_(59|6[0-5])$/,[['oak',49],['poplar',32],['plane',19]],[3,23],[1.5,15],0x74813e,0xfff6d9,.08,72,'Nièvre · bocage',1500,.7),
  montreal:site(/^trees_0[12]$/,[['plane',51],['poplar',25],['oak',24]],[3,36],[2,18],0x547539,0xeaffdf,.02,55,'Île Notre-Dame · ripisylve',3800,.75)
}
