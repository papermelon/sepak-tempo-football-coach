// Held poses make the clay athlete feel like stop-motion; feet remain on the floor.
export function idlePoseAt(elapsed){
  const t=(elapsed/1000)%36;
  if(t>=5&&t<7)return 7;
  if(t>=10&&t<12)return 8;
  if(t>=16&&t<18)return 9;
  if(t>=23&&t<25)return 10;
  if(t>=30&&t<32)return 11;
  return 0;
}
