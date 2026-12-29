const chapter=(()=>{
 const {names,data}=lessonTimeline
 const reader=document.createElement('dialog')
 reader.id='reader'
 reader.setAttribute('aria-labelledby','readerName')
 document.body.append(reader)
 const slices=[
 [null,[2,3,4,6,7,8,9],[0,1,2],[5,8],[10,11]],
 [null,[0,1,2,3],[4,5],[5,6],[7,8,9,10],[10,11,12]],
 [null,[0,1,2],[5],[7]],
 [null,[1,2,3,4],[5,6],[6,7,8,9],[9,10,11],[11,12],[13],[14]],
 [null,[2,3],[5],[4],[8],[9],[10],[11]]
 ]
 const tips=[
 {IT:'อิตาลีทำสัญญากับเยอรมนีและออสเตรีย-ฮังการีตั้งแต่ปี 1882 แต่ยังไม่เข้ารบในปี 1914'},
 {IT:'ปี 1914 เป็นกลาง ปี 1915 รบกับออสเตรีย-ฮังการี และปี 1916 จึงประกาศสงครามกับเยอรมนี',SI:'สยามเริ่มจากวางตัวเป็นกลาง แล้วเลือกเข้าฝ่ายสัมพันธมิตรในปี 1917 เพื่อเพิ่มโอกาสต่อรองหลังสงคราม',RU:'รัสเซียเริ่มรบเพื่อช่วยเซอร์เบีย แต่หลังการปฏิวัติ รัฐบาลใหม่ตัดสินใจถอนตัว',JP:'ญี่ปุ่นรบร่วมกับอังกฤษในครั้งที่ 1 ก่อนจะอยู่คนละฝ่ายกันในครั้งที่ 2'},
 {US:'สหรัฐฯ มีบทบาทสำคัญในการร่างสันติภาพ แต่ไม่เข้าเป็นสมาชิกสันนิบาตชาติ',SI:'สถานะฝ่ายชนะทำให้สยามเข้าร่วมการประชุมปารีสและเป็นสมาชิกผู้ก่อตั้งสันนิบาตชาติ'},
 {IT:'แรกเริ่มอิตาลีเข้าฝ่ายอักษะ ในปี 1943 รัฐบาลอิตาลีหันมารบกับเยอรมนี ขณะที่มุสโสลินียังนำรัฐบาลที่เยอรมนีสนับสนุนทางเหนือ',TH:'รัฐบาลไทยเป็นพันธมิตรกับญี่ปุ่น ขณะที่เสรีไทยทำงานกับฝ่ายสัมพันธมิตร ทั้งสองบทบาทเกิดขึ้นในเวลาเดียวกัน',SU:'ปี 1939 โซเวียตทำข้อตกลงไม่รุกรานกับเยอรมนี เมื่อเยอรมนีบุกในปี 1941 โซเวียตจึงเข้าฝ่ายสัมพันธมิตร',FR:'ฝรั่งเศสเข้ารบในปี 1939 หลังแพ้ศึกในปี 1940 รัฐบาลวิชีกับขบวนการฝรั่งเศสเสรีเลือกคนละทาง',US:'สหรัฐฯ ส่งความช่วยเหลือให้สัมพันธมิตรก่อนเข้ารบโดยตรงในเดือนธันวาคม 1941'},
 {TH:'ไทยส่งทหารช่วยเกาหลีใต้ และต่อมาสนับสนุนเวียดนามใต้ร่วมกับสหรัฐฯ ไทยไม่ได้เป็นสมาชิกนาโต',PR:'จีนช่วยทั้งเกาหลีเหนือและเวียดนามเหนือ แต่ไม่ได้เป็นสมาชิกสนธิสัญญาวอร์ซอ',SU:'จากพันธมิตรของสหรัฐฯ ในสงครามโลกครั้งที่ 2 สู่ผู้นำฝ่ายตะวันออกในสงครามเย็น'}
 ]
 let n=0,p=0,id='',saved=0
 const here=key=>reader.querySelector('#'+key)
 const btn=(action,label,cls='',extra='')=>'<button type="button" class="'+cls+'" data-act="'+action+'" '+extra+'>'+label+'</button>'
 function open(nr,scene){
  if(modal.open)modal.close()
  n=nr;p=0;id='';saved=0
  const ch=data[n]
  reader.style.setProperty('--tone',lessons[n][2])
  reader.innerHTML='<div class="rdTop"><span class="rdBadge">'+(n+1)+'</span><div><b id="readerName">'+lessons[n][0]+'</b><small>ค.ศ. '+ch.range+' · '+ch.events.length+' เหตุการณ์</small></div>'+btn('dismiss',icon('x'),'rdX','aria-label="ปิดบทเรียน" autofocus')+'</div><div class="rdBody" id="readerPage"><section id="rosters"></section><section id="eventRail"></section></div><div class="rdBottom">'+btn('top',icon('flag')+'ดูประเทศ','rdHome')+btn('jump',icon('history')+'ไทม์ไลน์','rdJump')+btn('more',n===4?'ทบทวน':'บทถัดไป','rdNext')+'</div>'
  if(!reader.open)reader.showModal()
  draw()
  here('readerPage').scrollTop=0
  if(scene!==undefined){
   const summary=here('review'+scene)
   summary.open=true
   summary.scrollIntoView({block:'start'})
  }
 }
 function draw(){
  const ch=data[n],period=ch.periods[p],filters=slices[n][p]
  const list=ch.events.filter((e,i)=>id?e[2].split(' ').includes(id):!filters||filters.includes(i))
  const relevant=filters?list.filter(e=>filters.includes(ch.events.indexOf(e))):[]
  const focusEvent=relevant.find(e=>e[0].match(/\d{4}/)?.[0]===period[0])||relevant[0]
  const markup=period.slice(2).map(g=>'<div class="camp c'+g.color+'"><h4>'+g.label+'</h4><div>'+g.ids.map(code=>btn('country-'+code,names[code],'nation','aria-pressed="'+(code===id)+'"')).join('')+'</div></div>').join('')
  here('rosters').innerHTML=(n===0||n===4?'<a class="colonialLink" href="colonies.html'+(n===4?'?year=1960':'')+'">'+icon('globe')+'แผนที่การล่าอาณานิคม <span>สำรวจ ›</span></a><a class="colonialLink policyLink" href="empires.html">'+icon('book-open')+'เจ้าอาณานิคม 9 ชาติ <span>ดูนโยบาย ›</span></a>':'')+'<div class="rdHeading">'+icon('flag')+'<h3>'+(n===0&&p===1?'ใครเข้าควบคุมพื้นที่ใด':n===2?'ใครมีบทบาทอย่างไร':'ประเทศไหนอยู่ฝ่ายใด')+'</h3></div><div class="rdTabs tabs'+ch.periods.length+'" aria-label="เลือกช่วงเวลาหรือเหตุการณ์">'+ch.periods.map((r,i)=>btn('slice-'+i,r[0],'','aria-pressed="'+(i===p)+'"')).join('')+'</div><div class="rdTip">'+icon('hand')+'แตะชื่อประเทศเพื่อดูเหตุการณ์ที่เกี่ยวข้อง</div>'+markup+'<p class="rdBlurb">'+period[1]+'</p><small class="rdScope">คัดเฉพาะประเทศที่เกี่ยวข้องกับบทเรียนนี้</small>'
  let heading=id?names[id]:p?(/^[0-9]/.test(period[0])?'ค.ศ. ':'กรณีศึกษา · ')+period[0]:'ลำดับเหตุการณ์'
  let lead=id?tips[n][id]:''
  here('eventRail').innerHTML='<div class="rdHeading" tabindex="-1" id="railName">'+icon('history')+'<h3>'+heading+'</h3><small>'+list.length+' เหตุการณ์</small></div>'+
   (id?'<div class="rdFilter">ตลอดบทเรียนนี้ '+btn('reset',icon('x')+'ดูทั้งหมด')+'</div>':p?'<div class="rdFilter">เหตุการณ์สำคัญในช่วงนี้ '+btn('reset','ดูทั้งบท')+'</div>':'')+
   (lead?'<p class="rdBlurb">'+lead+'</p>':'')+
   '<div class="rdTrack">'+list.map(([when,title,codes,body,after,film],i)=>'<details '+((focusEvent?list[i]===focusEvent:i===0)?'open':'')+'><summary><small>'+when+'</small><strong>'+title+'</strong></summary><div class="rdEvent"><p>'+body+'</p><p class="rdResult">'+after+'</p>'+(film?btn('film-'+film.join('-'),icon('play')+'ดูฉากที่เกี่ยวข้อง','rdLink'):'')+'</div></details>').join('')+'</div>'+
   (id||p?btn('reset','กลับไปดูไทม์ไลน์ทั้งบท','rdWide'):'')+
   '<div class="rdWrap"><b>'+icon('lightbulb')+'จำไว้สักเรื่อง</b>'+ch.take+'</div><div class="rdReview"><h3>ทบทวนท้ายบท</h3>'+lessons[n][3].map(([when,title,body,ask,mi,world],i)=>'<details id="review'+i+'"><summary>'+title+'</summary><small>'+when+'</small><p>'+body+'</p><p><b>ชวนคิด</b> '+ask+'</p>'+btn('map-'+mi+'-'+world,icon('map')+'ดูแผนที่ปี '+dates[mi],'rdLink')+btn('film-'+mi+'-0',icon('play')+'ดูภาพเคลื่อนไหว','rdLink')+'</details>').join('')+'<details><summary>แหล่งข้อมูลของบทนี้</summary>'+ch.refs.map(([label,url])=>'<a href="'+url+'" target="_blank" rel="noopener">'+label+'</a>').join('')+'</details></div>'
  here('eventRail').scrollTop=0
  here('rosters').scrollTop=0
  reader.querySelector('.rdJump').innerHTML=icon('history')+'ไทม์ไลน์ '+list.length
 }
 const desktop=()=>matchMedia('(min-width: 850px)').matches
 function scrollRail(){
  if(!desktop())here('readerPage').scrollTop=here('eventRail').offsetTop
  here('eventRail').scrollTop=0
  here('railName').focus({preventScroll:true})
 }
 reader.onclick=e=>{
  if(e.target===reader){const r=reader.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)reader.close();return}
  const button=e.target.closest('[data-act]')
  if(!button)return
  const [action,k,j]=button.dataset.act.split('-')
  switch(action){
   case 'dismiss':reader.close();break
   case 'top':{
    const old=id
    id='';draw()
    here('readerPage').scrollTop=desktop()?0:saved
    const target=reader.querySelector('[data-act="'+(old?'country-'+old:'slice-'+p)+'"]')
    if(target)target.focus({preventScroll:true})
    if(!old)here('readerPage').scrollTop=0
    break
   }
   case 'slice':
    p=+k;id='';saved=0;draw();here('readerPage').scrollTop=0
    reader.querySelector('[data-act="slice-'+p+'"]').focus({preventScroll:true});break
   case 'country':{
    saved=here('readerPage').scrollTop
    const old=here('rosters').scrollTop
    id=id===k?'':k;draw();here('rosters').scrollTop=old;scrollRail();break
   }
   case 'reset':p=0;id='';saved=0;draw();scrollRail();break
   case 'jump':scrollRail();break
   case 'film':if(!player.open)player.showModal();renderSlide(+k,+j,true);break
   case 'map':reader.close();goToMap(+k,+j);break
   case 'more':if(n===4){reader.close();startQuiz(2)}else open(n+1);break
  }
 }
 return open
})()
if(location.hash==='#colonial-lesson'||location.hash==='#colonial-cold'){
 const first=location.hash==='#colonial-lesson'
 chapter(first?0:4)
 if(first)document.querySelector('#reader [data-act="slice-1"]').click()
 history.replaceState(null,'',location.href.split('#')[0]+'#lessons')
}
