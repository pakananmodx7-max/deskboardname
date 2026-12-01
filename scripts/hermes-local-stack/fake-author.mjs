/**
 * The scripted "secretary" of the local stand-in runtime — DEV ONLY, no model.
 *
 * It does, with fixed patterns, what the worker's rules ask a real model to do: propose a plan with
 * committees from the staff directory, adjust it in conversation, create the document when told to,
 * and put real content into it in ONE proposal. Every tool call goes through hermes-agent for real,
 * so the checks, the approval and the Studio are exercised exactly as on Production.
 * What a real model would understand or write is NOT tested here.
 */

/** one conversation = one runtime session (the worker names it) */
const sessions = new Map()
const state = (key) => {
  if (!sessions.has(key)) sessions.set(key, { topic: null, plan: null, staff: null, subject: null, lesson: null, exam: null })
  return sessions.get(key)
}

const TOPICS = {
  วันพ่อ: { name: 'กิจกรรมวันพ่อแห่งชาติ', why: 'ด้วยวันที่ 5 ธันวาคมของทุกปีเป็นวันพ่อแห่งชาติ โรงเรียนจึงกำหนดจัดกิจกรรมเพื่อให้นักเรียนได้แสดงความกตัญญูกตเวทีต่อผู้มีพระคุณ', purpose: '- เพื่อให้นักเรียนได้แสดงความกตัญญูกตเวทีต่อบิดา\n- เพื่อส่งเสริมความสัมพันธ์อันดีระหว่างบ้านกับโรงเรียน' },
  วันแม่: { name: 'กิจกรรมวันแม่แห่งชาติ', why: 'ด้วยวันที่ 12 สิงหาคมของทุกปีเป็นวันแม่แห่งชาติ โรงเรียนจึงกำหนดจัดกิจกรรมเพื่อให้นักเรียนได้แสดงความกตัญญูกตเวทีต่อมารดา', purpose: '- เพื่อให้นักเรียนได้แสดงความกตัญญูกตเวทีต่อมารดา\n- เพื่อเสริมสร้างความสัมพันธ์ในครอบครัว' },
  ไหว้ครู: { name: 'พิธีไหว้ครู', why: 'ด้วยโรงเรียนกำหนดจัดพิธีไหว้ครู เพื่อให้นักเรียนได้แสดงความเคารพและระลึกถึงพระคุณของครู', purpose: '- เพื่อให้นักเรียนได้แสดงความเคารพต่อครู\n- เพื่อสืบสานประเพณีอันดีงาม' },
  กีฬาสี: { name: 'การแข่งขันกีฬาสีภายในโรงเรียน', why: 'ด้วยโรงเรียนกำหนดจัดการแข่งขันกีฬาสีภายใน เพื่อส่งเสริมสุขภาพ ความสามัคคี และน้ำใจนักกีฬาของนักเรียน', purpose: '- เพื่อส่งเสริมให้นักเรียนออกกำลังกายและมีสุขภาพแข็งแรง\n- เพื่อปลูกฝังความสามัคคีและน้ำใจนักกีฬา' },
}
const topicOf = (text) => Object.keys(TOPICS).find((k) => text.includes(k)) ?? null

const DUTIES = {
  อำนวยการ: 'อำนวยการ กำกับ ดูแล และให้คำปรึกษาแก่คณะกรรมการฝ่ายต่าง ๆ',
  ดำเนินงาน: 'วางแผนและประสานการดำเนินงานให้เป็นไปตามกำหนดการ',
  พิธีการ: 'จัดลำดับพิธีการ ดำเนินรายการ และทำหน้าที่พิธีกร',
  สถานที่: 'จัดเตรียมและตกแต่งสถานที่ให้พร้อมก่อนวันงาน',
  อาหาร: 'จัดเตรียมอาหาร เครื่องดื่ม และดูแลการบริการ',
  ประเมินผล: 'จัดทำแบบประเมิน รวบรวม และสรุปผลการดำเนินงาน',
  จัดการแข่งขัน: 'จัดการแข่งขันและตัดสินกีฬาทุกประเภท',
}
const groupName = (short) => (short === 'อำนวยการ' ? 'คณะกรรมการอำนวยการ' : `คณะกรรมการฝ่าย${short}`)
const shortOf = (name) => name.replace(/^คณะกรรมการ(ฝ่าย)?/, '')

/** committees from the directory: executives direct, the rest are spread evenly; roles by position in the list */
function draftPlan(staff, shorts) {
  const boss = staff.filter((s) => /ผู้อำนวยการ/.test(s.position ?? ''))
  const rest = staff.filter((s) => !boss.includes(s))
  const groups = shorts.map((short) => ({ short, name: groupName(short), members: [], duties: [DUTIES[short] ?? `ปฏิบัติหน้าที่ฝ่าย${short}ตามที่ได้รับมอบหมาย`] }))
  groups[0].members.push(...(boss.length ? boss : rest.splice(0, 1)).map((s) => s.staffId))
  const others = groups.slice(1)
  rest.forEach((s, i) => others[i % Math.max(1, others.length)]?.members.push(s.staffId))
  return groups
}
const roleAt = (i, n) => (i === 0 ? 'ประธานกรรมการ' : i === n - 1 && n > 1 ? 'กรรมการและเลขานุการ' : 'กรรมการ')
const nameOf = (st, id) => st.staff.find((s) => s.staffId === id)?.name ?? '?'
const describe = (st) => st.plan.map((g, i) => `${i + 1}. **${g.name}** (${g.members.length} คน): ${g.members.map((id, k) => `${nameOf(st, id)} (${roleAt(k, g.members.length)})`).join(', ') || 'ยังไม่มีรายชื่อ'}\n   หน้าที่: ${g.duties.join(' · ')}`).join('\n')
const repeated = (st) => {
  const count = new Map()
  for (const g of st.plan) for (const id of g.members) count.set(id, (count.get(id) ?? 0) + 1)
  const twice = [...count].filter(([, n]) => n > 1).map(([id]) => nameOf(st, id))
  return twice.length ? `\nหมายเหตุ: ${twice.join(', ')} อยู่มากกว่าหนึ่งฝ่าย` : ''
}
const findGroup = (st, word) => st.plan.find((g) => g.short.includes(word) || word.includes(g.short))
const groupsValue = (st) => st.plan.map((g) => ({ name: g.name, members: g.members.map((staffId, k) => ({ staffId, role: roleAt(k, g.members.length) })), duties: g.duties.map((text) => ({ text })), subs: [] }))

async function loadStaff(st, callTool) {
  if (!st.staff) st.staff = (await callTool('search_staff', {})).data?.staff ?? []
  return st.staff
}

const LESSON = (subject, topic) => ['แผนการจัดการเรียนรู้ที่ 1', `เรื่อง ${topic}`, 'สาระสำคัญ', `${topic}เป็นพื้นฐานสำคัญของ${subject} ผู้เรียนต้องรู้และปฏิบัติได้ถูกต้อง`, 'จุดประสงค์การเรียนรู้', `1. อธิบายหลักการของ${topic}ได้`].join('\n')
const EXAM = (topic) => [`1. ข้อใดเป็นหลักสำคัญของ${topic}`, 'ก. ทำงานอย่างเร่งรีบ', 'ข. ตรวจสอบความพร้อมก่อนลงมือทำ', 'ค. ไม่ต้องใช้อุปกรณ์ป้องกัน', 'ง. ทำงานตามลำพังเสมอ', 'เฉลย: ข', `2. ข้อใดไม่ใช่การปฏิบัติที่ถูกต้องเกี่ยวกับ${topic}`, 'ก. สวมอุปกรณ์ป้องกัน', 'ข. จัดเก็บเครื่องมือให้เรียบร้อย', 'ค. หยอกล้อกันขณะปฏิบัติงาน', 'ง. แจ้งครูเมื่อพบสิ่งผิดปกติ', 'เฉลย: ค'].join('\n')

/**
 * Returns the reply, or null when the request is not secretary work.
 * `callTool(tool, args)` calls hermes-agent with the runtime's own connection.
 */
export async function secretary({ request, context, sessionKey, callTool }) {
  const st = state(sessionKey ?? 'none')
  const proposed = (r, what) => (r.status === 'pending_approval' ? `เสนอสร้าง${what}แล้ว รอคุณอนุมัติในแผงนี้ — อนุมัติแล้วเมนเนมจะใส่เนื้อหาให้ต่อเอง` : `ยังสร้าง${what}ไม่ได้: ${r.error?.message ?? r.error?.code ?? 'ไม่ทราบสาเหตุ'}`)
  const create = async (category, title, what) => {
    const found = await callTool('search_templates', { category })
    const template = (found.data?.templates ?? []).find((t) => t.usable)
    if (!template) return `ยังไม่มีแม่แบบสำหรับ${what}`
    return proposed(await callTool('create_document_from_template', { templateVersionId: template.templateVersionId, title }), `ฉบับร่าง "${title}"`)
  }

  // ── the draft exists (the teacher approved, or has it open): put the content in, once ──
  if (request.startsWith('ครูอนุมัติแล้ว')) {
    if (!context.documentId) return 'ยังไม่ทราบว่าเป็นเอกสารฉบับใด'
    const outline = await callTool('get_document_outline', { documentId: context.documentId, withForm: true })
    if (!outline.ok) return `อ่านเอกสารนี้ไม่ได้: ${outline.error?.message ?? outline.error?.code}`
    const d = outline.data
    const topic = TOPICS[st.topic] ?? { name: st.subject ?? d.title, why: `ด้วยโรงเรียนกำหนดจัด${st.subject ?? d.title}`, purpose: '- เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย' }
    const send = async (summary, commands) => {
      const r = await callTool('propose_document_changes', { documentId: d.documentId, baseSeq: d.headSeq, summary, commands })
      if (!r.ok) return `ใส่เนื้อหาไม่สำเร็จ: ${r.error?.message ?? r.error?.code}`
      const twice = r.data?.people?.inMoreThanOneGroup ?? []
      return `ใส่เนื้อหาลงใน **${d.title}** แล้ว (${summary})${twice.length ? ` · ${twice.map((p) => p.name).join(', ')} อยู่มากกว่าหนึ่งฝ่าย` : ''}\nยังขาด: เลขที่ วันที่ และสถานที่ — บอกเมนเนมได้เลย หรือกรอกเองในเอกสาร\nเปิดเอกสารเพื่อดูก่อนและหลัง แล้วกดยอมรับ`
    }
    if (d.category === 'official_order') {
      await loadStaff(st, callTool)
      if (!st.plan) st.plan = draftPlan(st.staff, st.topic === 'กีฬาสี' ? ['อำนวยการ', 'จัดการแข่งขัน', 'สถานที่', 'ประเมินผล'] : ['อำนวยการ', 'ดำเนินงาน', 'พิธีการ', 'สถานที่'])
      return send(`เรื่อง หลักการและเหตุผล วัตถุประสงค์ และคณะกรรมการ ${st.plan.length} ฝ่าย`, [
        { type: 'set_field', path: ['subject'], value: `แต่งตั้งคณะกรรมการดำเนินงาน${topic.name}` },
        { type: 'set_field', path: ['rationale'], value: `${topic.why} เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังนี้` },
        { type: 'set_field', path: ['activity', 'name'], value: topic.name },
        { type: 'set_field', path: ['activity', 'purpose'], value: topic.purpose },
        { type: 'set_field', path: ['groups'], value: groupsValue(st) },
      ])
    }
    if (d.category === 'memo') {
      return send('เรื่อง เรียน และเนื้อความ', [
        { type: 'set_field', path: ['subject'], value: `ขออนุญาตจัด${topic.name}` },
        { type: 'set_field', path: ['to'], value: 'ผู้อำนวยการโรงเรียน' },
        { type: 'set_field', path: ['body'], value: `${topic.why} ในการนี้ จึงขออนุญาตจัด${topic.name} โดยมีวัตถุประสงค์ดังนี้\n${topic.purpose}` },
      ])
    }
    if (d.category === 'official_letter') {
      return send('เรื่อง และเนื้อความ', [
        { type: 'set_field', path: ['subject'], value: `ขอเชิญร่วม${topic.name}` },
        { type: 'set_field', path: ['body'], value: `${topic.why} ในการนี้ โรงเรียนจึงขอเรียนเชิญท่านร่วมเป็นเกียรติใน${topic.name} ตามวัน เวลา และสถานที่ที่จะแจ้งให้ทราบต่อไป` },
      ])
    }
    if (d.category === 'lesson_plan' || d.category === 'exam') {
      const exam = d.category === 'exam'
      const about = (exam ? st.exam : st.lesson) ?? { subject: 'รายวิชา', topic: d.title }
      const r = await callTool('propose_document_intent', { documentId: d.documentId, baseSeq: d.headSeq, summary: exam ? `ข้อสอบเรื่อง ${about.topic}` : `แผนการสอนเรื่อง ${about.topic}`, intent: exam ? 'exam.import_text' : 'lesson.import_text', params: { text: exam ? EXAM(about.topic) : LESSON(about.subject, about.topic), mode: 'replace' } })
      return r.ok ? `ร่าง${exam ? 'ข้อสอบ' : 'แผนการสอน'}เรื่อง ${about.topic} ลงใน **${d.title}** แล้ว เปิดเอกสารเพื่อดูก่อนและหลัง แล้วกดยอมรับ` : `ใส่เนื้อหาไม่สำเร็จ: ${r.error?.message ?? r.error?.code}`
    }
    return 'ยังไม่รองรับเอกสารประเภทนี้'
  }

  // ── a short request about an activity: look up, propose a way with choices, ask only what is missing ──
  if (/จะจัด(งาน|กิจกรรม)|ช่วยจัดให้/.test(request) && !context.documentId) {
    st.topic = topicOf(request)
    const profile = await callTool('get_school_profile', {})
    await loadStaff(st, callTool)
    if (st.staff.length === 0) return 'ยังไม่มีบุคลากรในทะเบียน จึงยังเสนอรายชื่อไม่ได้ — เพิ่มบุคลากรก่อน หรือบอกรายชื่อที่ต้องการ'
    st.plan = draftPlan(st.staff, ['อำนวยการ', 'ดำเนินงาน', 'พิธีการ', 'สถานที่'])
    const t = TOPICS[st.topic] ?? { name: 'กิจกรรม' }
    return `เมนเนมเสนอแนวทาง${t.name}ของ${profile.data?.school?.name ?? 'โรงเรียน'}ดังนี้ (ยังไม่ได้ค้นจากเว็บ)\n\n${describe(st)}${repeated(st)}\n\nขอทราบเพิ่ม: วันจัดงานและสถานที่\n\nเลือกได้เลย\n1) ใช้ตามนี้ แล้วให้จัดทำคำสั่งแต่งตั้ง\n2) ปรับฝ่ายหรือรายชื่อ บอกได้เลยว่าจะเพิ่ม ลด หรือย้ายใคร\n3) คุณกำหนดเองทั้งหมด`
  }

  // ── adjusting the proposal in conversation; with a document, the adjusted list is proposed into it ──
  if (st.plan && /เพิ่มฝ่าย|ย้าย|เอาครูกลุ่มสาระ|รับผิดชอบ|กระจายคน|เปลี่ยนประธาน|ลบฝ่าย|ตัดฝ่าย/.test(request)) {
    await loadStaff(st, callTool)
    let changed = ''
    let m
    if ((m = request.match(/เพิ่มฝ่าย([^\s]+?)(แล้ว|และ|\s|$)/))) {
      const load = (id) => st.plan.filter((g) => g.members.includes(id)).length
      const pick = st.staff.filter((s) => !/ผู้อำนวยการ/.test(s.position ?? '')).sort((a, b) => load(a.staffId) - load(b.staffId)).slice(0, 2).map((s) => s.staffId)
      st.plan.push({ short: m[1], name: groupName(m[1]), members: pick, duties: [DUTIES[m[1]] ?? `ปฏิบัติหน้าที่ฝ่าย${m[1]}ตามที่ได้รับมอบหมาย`] })
      changed = `เพิ่ม${groupName(m[1])} มี ${pick.map((id) => nameOf(st, id)).join(' และ ')}`
    } else if ((m = request.match(/ย้าย(.+?)ไปฝ่าย([^\s]+)/))) {
      const who = st.staff.find((s) => s.name.includes(m[1].replace(/^ครู/, '').trim()))
      const to = findGroup(st, m[2])
      if (!who) return `ไม่พบ "${m[1].trim()}" ในทะเบียนบุคลากร หมายถึงท่านใดครับ`
      if (!to) return `ยังไม่มีฝ่าย${m[2]} ต้องการให้เพิ่มฝ่ายนี้ไหมครับ`
      for (const g of st.plan) g.members = g.members.filter((id) => id !== who.staffId)
      to.members.push(who.staffId)
      changed = `ย้าย${who.name}ไป${to.name}`
    } else if ((m = request.match(/เอาครูกลุ่มสาระ([^\s]+?)ไป(?:ช่วย)?(?:งาน)?([^\s]+)/))) {
      const people = st.staff.filter((s) => (s.learningArea ?? '').includes(m[1]))
      const to = findGroup(st, m[2].replace('พิธีกร', 'พิธีการ'))
      if (!people.length) return `ไม่พบครูกลุ่มสาระ${m[1]}ในทะเบียน`
      if (!to) return `ยังไม่มีฝ่ายที่ดูแลงาน${m[2]} ต้องการให้เพิ่มไหมครับ`
      for (const p of people) {
        for (const g of st.plan) g.members = g.members.filter((id) => id !== p.staffId)
        to.members.push(p.staffId)
      }
      changed = `ให้${people.map((p) => p.name).join(', ')} (กลุ่มสาระ${m[1]}) อยู่${to.name}`
    } else if ((m = request.match(/ให้ฝ่าย([^\s]+?)รับผิดชอบ(.+)/))) {
      const to = findGroup(st, m[1])
      if (!to) return `ยังไม่มีฝ่าย${m[1]} ต้องการให้เพิ่มไหมครับ`
      to.duties.push(m[2].trim())
      changed = `เพิ่มหน้าที่ของ${to.name}: ${m[2].trim()}`
    } else if (/กระจายคน/.test(request)) {
      const all = st.plan.slice(1).flatMap((g) => g.members)
      st.plan.slice(1).forEach((g) => (g.members = []))
      all.forEach((id, i) => st.plan[1 + (i % (st.plan.length - 1))].members.push(id))
      changed = `กระจายคนใหม่ให้แต่ละฝ่ายใกล้เคียงกัน (${st.plan.map((g) => `${g.short} ${g.members.length}`).join(' · ')})`
    } else if ((m = request.match(/เปลี่ยนประธานฝ่าย([^\s]+?)เป็น(.+)/))) {
      const to = findGroup(st, m[1])
      const who = st.staff.find((s) => s.name.includes(m[2].replace(/^ครู/, '').trim()))
      if (!to || !who) return 'ไม่พบฝ่ายหรือบุคลากรที่ระบุ ช่วยบอกอีกครั้งครับ'
      for (const g of st.plan) g.members = g.members.filter((id) => id !== who.staffId)
      to.members.unshift(who.staffId)
      changed = `ให้${who.name}เป็นประธาน${to.name}`
    } else if ((m = request.match(/(?:ลบ|ตัด)ฝ่าย([^\s]+)/))) {
      const gone = findGroup(st, m[1])
      if (!gone) return `ไม่มีฝ่าย${m[1]}อยู่แล้ว`
      st.plan = st.plan.filter((g) => g !== gone)
      changed = `ตัด${gone.name}ออก`
    }
    if (!context.documentId) return `ปรับแล้ว: ${changed}${repeated(st)}\nต้องการปรับอะไรอีก หรือให้จัดทำคำสั่งแต่งตั้งเลยครับ`
    // the document exists: read what it holds, then propose the whole adjusted list into THIS document
    const now = await callTool('get_document_fields', { documentId: context.documentId, paths: ['groups'] })
    if (!now.ok) return `อ่านเอกสารนี้ไม่ได้: ${now.error?.message ?? now.error?.code}`
    const r = await callTool('propose_document_changes', { documentId: context.documentId, baseSeq: now.data.headSeq, summary: changed, commands: [{ type: 'set_field', path: ['groups'], value: groupsValue(st) }] })
    return r.ok ? `เสนอปรับในเอกสารแล้ว: ${changed} — เปิดดูก่อนและหลัง แล้วกดยอมรับ` : `ปรับไม่สำเร็จ: ${r.error?.message ?? r.error?.code}`
  }

  // ── "make it": one document per request, content follows after approval ──
  if (/จัดทำคำสั่ง|ทำคำสั่งแต่งตั้ง/.test(request)) {
    st.topic = st.topic ?? topicOf(request)
    const t = TOPICS[st.topic]
    return create('official_order', `คำสั่งแต่งตั้งคณะกรรมการดำเนินงาน${t?.name ?? 'กิจกรรม'}`, 'คำสั่ง')
  }
  if (/ช่วยทำบันทึกข้อความ/.test(request)) {
    st.topic = topicOf(request)
    return create('memo', `บันทึกข้อความขออนุญาตจัด${TOPICS[st.topic]?.name ?? 'กิจกรรม'}`, 'บันทึกข้อความ')
  }
  if (/ช่วยทำหนังสือ/.test(request)) {
    st.topic = topicOf(request)
    return create('official_letter', `หนังสือเชิญร่วม${TOPICS[st.topic]?.name ?? 'กิจกรรม'}`, 'หนังสือราชการ')
  }
  const teach = request.match(/ช่วยทำ(แผนการสอน|ข้อสอบ)\s*วิชา(\S+).*?เรื่อง\s*(\S+)/)
  if (teach) {
    const about = { subject: teach[2], topic: teach[3] }
    if (teach[1] === 'ข้อสอบ') st.exam = about
    else st.lesson = about
    return create(teach[1] === 'ข้อสอบ' ? 'exam' : 'lesson_plan', `${teach[1]} ${about.subject} เรื่อง ${about.topic}`, teach[1])
  }
  if (/ช่วยทำ(แผนการสอน|ข้อสอบ)/.test(request)) return 'ได้ครับ ขอทราบ วิชา ระดับชั้น และเรื่องที่จะสอน (เช่น "ช่วยทำแผนการสอน วิชาการงานอาชีพ ม.3 เรื่อง ความปลอดภัยในงานช่างไม้")'
  return null
}
