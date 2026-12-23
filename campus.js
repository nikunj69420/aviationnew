// The campus directory, after AviationSpot360_Virtual_Aviation_Academy_Blueprint.pdf (v1.0, December 2026): four
// floors, each a division, each room with a code (G-01, F1-08 ...), a name and what it holds. academy.js reads it
// for the door signs, main.js for the visits, the reception chooser and the floor directory, and for the room pages
// of the rooms that have no hand-written page in index.html (those are made from `info` and `points` here).
//
// id: the room's id in the site. The rooms that were here before keep theirs (A, B, D, S, C); the blueprint's
//     rooms that share one of them say so (F1-02 is the same classroom as F1-01: `same: 'D'`).
// fit: true where the room is built and furnished in 3D (you walk in); the rest are doors on the corridors, and
//     their page opens at the door.
// status: what's true of the service today, shown on its page (the blueprint asks for it: section 10).
//     'live' (offered now), 'enquire' (details on enquiry), 'planned' (coming soon).

/** where enquiries go (the Help & Support Centre's form sends to it): left empty until there's an address */
export const CONTACT = { email: '', phone: '' };

/** the Careers page's list of openings: { title, info } each. Empty: the page says so, and still takes introductions */
export const OPENINGS = [];
/** the Sponsors page's list of who supports the academy: { name, info } each. Empty: the page doesn't claim any (and
 *  the partner wall in the room keeps its frames free) */
export const PARTNERS = [];
/** what people can come to us for on each page (the form's choices too): the name, a line, and a few words for the
 *  boards in the 3D rooms */
export const CAREER_AREAS = [
  ['Ground instructors', 'Teach DGCA subjects to CPL and ATPL students, live or recorded.', 'Live classes and recordings'],
  ['Mentors', 'Pilots and cadets who can guide a student’s plan and keep them on it.', 'Guide a student’s plan'],
  ['Content and questions', 'Write, check and update study material and practice questions.', 'Write, check and update'],
  ['Student support', 'Answer enquiries and help students from enrolment to their exams.', 'From enrolment to exams'],
  ['Media and design', 'Video, graphics and social media that explain aviation clearly.', 'Video, graphics, social'],
  ['Web and technology', 'Help build this virtual academy and the tools inside it.', 'Build the virtual academy'],
];
export const SPONSOR_WAYS = [
  ['Support a student', 'Contribute towards training or study costs for someone who needs it.', 'Towards training or study costs'],
  ['Books and equipment', 'Study material, headsets, charts, computers or simulator hardware.', 'Material, headsets, hardware'],
  ['Share your expertise', 'A guest session, a mentoring slot or a visit to your facility.', 'Guest sessions, mentoring'],
  ['Back an event', 'A webinar, workshop, competition or career day for students.', 'Webinars, workshops, career days'],
  ['Partner organisations', 'Flight schools, airlines, colleges and aviation businesses working with us.', 'Schools, airlines, businesses'],
  ['Something of your own', 'If you have another idea, we would like to hear it.', 'We would like to hear it'],
];

export const FLOORS_INFO = [
  { key: 'G', label: 'Ground Floor', short: 'G', division: 'Corporate Headquarters & Welcome Centre',
    purpose: 'Brand story, people, credibility, community, careers and support.' },
  { key: '1', label: 'First Floor', short: '1F', division: 'DGCA Academic & Learning Centre',
    purpose: 'CPL/ATPL learning, mentorship, RTR, question practice and the library.' },
  { key: '2', label: 'Second Floor', short: '2F', division: 'Airline Career & Professional Development',
    purpose: 'Cadet preparation, airline preparation, A320/B737 and type-rating-related services.' },
  { key: '3', label: 'Third Floor', short: '3F', division: 'Global Aviation & Airside Experience',
    purpose: 'Flight-training pathways abroad, the virtual airport, the hangar, the ATC tower and interactive experiences.' },
];

const R = (floor, code, id, name, group, info, extra = {}) => ({ floor, code, id, name, group, info, status: 'enquire', ...extra });

/** every room in the blueprint, as it lists them (merged below into the rooms the site shows) */
export const BLUEPRINT = [
  // ---- ground floor
  R('G', 'G-01', 'A', 'Founder’s Office', null, 'Founder introduction, aviation journey, credentials, vision, mission and leadership message.', { fit: true, status: 'live' }),
  R('G', 'G-02', 'B', 'Team Office', null, 'Team members, mentors, instructors, management and their roles.', { fit: true, status: 'live' }),
  R('G', 'G-03', 'G03', 'About Us', null, 'AviationSpot360’s origin, story, purpose, milestones and an overview of the organisation.', { fit: true, status: 'live',
    points: ['How AviationSpot360 began', 'Our purpose: the Airspace of Awareness', 'Milestones so far', 'How the organisation works'] }),
  R('G', 'G-04', 'G04', 'Why AviationSpot360?', null, 'Our teaching approach, what sets us apart, transparency, the support model and reasons to choose the platform.', { status: 'live',
    points: ['Teaching approach', 'Transparency about every service', 'The support model, before and after enrolment', 'What students can expect, and what they can’t'] }),
  R('G', 'G-05', 'G05', 'Testimonials Room', null, 'Student feedback, verified testimonials, video stories and learner experiences.', { status: 'planned',
    points: ['Verified student feedback', 'Video stories', 'Learner experiences, in their own words'] }),
  R('G', 'G-06', 'G06', 'Community Lounge', null, 'Our official WhatsApp groups, Instagram, YouTube, Telegram and other channels, each with what it’s for.', { fit: true, status: 'live',
    points: ['Announcements', 'Student discussion', 'Video learning', 'Updates'], note: 'Public groups are listed apart from the private communities for enrolled students. Only verified, official links are given here.' }),
  R('G', 'G-07', 'G07', 'Help & Support Centre', null, 'FAQs, the enquiry form, contact details, technical support and admission assistance.', { fit: true, status: 'live', help: true,
    points: ['Frequently asked questions', 'Enquiries and admissions', 'Technical support'] }),
  // (added to the blueprint at the academy's request, 22 Dec 2026: the two rooms either side of the lobby)
  R('G', 'G-08', 'G08', 'Careers', null, 'Teach, mentor or work behind the scenes: tell us what you do, and how you’d like to be part of the academy.', { fit: true, status: 'live', page: 'careers', sub: 'Work with us' }),
  R('G', 'G-09', 'G09', 'Sponsors & Partners', null, 'If you like the work we do, there are many ways to stand behind it. Come forward, and let’s talk about how.', { fit: true, status: 'live', page: 'sponsors', sub: 'Support the work we do' }),
  R('G', 'C', 'C', 'Airside', null, 'Out onto the airfield: the apron, taxiways, runway, hangars and tower.', { fit: true, status: 'live', door: 'C' }),

  // ---- first floor
  R('1', 'F1-01', 'D', 'CPL Training Classroom', 'Live ground training', 'Course overview, subjects, faculty, batch schedule, duration, fees, inclusions, a demo lecture and enrolment.', { fit: true, status: 'live' }),
  R('1', 'F1-02', 'D', 'ATPL Training Classroom', 'Live ground training', 'Course overview, subjects, faculty, batch schedule, duration, fees, inclusions, a demo lecture and enrolment.', { fit: true, status: 'live', same: 'D' }),
  R('1', 'F1-03', 'F103', 'CPL Recorded Sessions', 'Recorded learning', 'Recorded course modules, sample lectures, access duration, package details and enrolment.', { fit: true,
    points: ['Recorded course modules', 'Sample lectures', 'Access duration', 'Package details'] }),
  R('1', 'F1-04', 'F104', 'ATPL Recorded Sessions', 'Recorded learning', 'Recorded course modules, sample lectures, access duration, package details and enrolment.', {
    points: ['Recorded course modules', 'Sample lectures', 'Access duration', 'Package details'] }),
  R('1', 'F1-05', 'S', 'CPL Self-Study Mentorship', 'Self-study mentorship', 'A study roadmap, planning, mentor support, accountability, progress tracking and enrolment.', { fit: true, status: 'live' }),
  R('1', 'F1-06', 'S', 'ATPL Self-Study Mentorship', 'Self-study mentorship', 'An ATPL-specific study roadmap, planning, mentor support, accountability and enrolment.', { fit: true, status: 'live', same: 'S' }),
  R('1', 'F1-07', 'F107', 'Recorded Self-Study Sessions', 'Self-study mentorship', 'Recorded guidance modules, demonstrations, programme inclusions and access details.', {
    points: ['Recorded guidance modules', 'Demonstrations', 'Programme inclusions', 'Access details'] }),
  R('1', 'F1-08', 'F108', 'RTR Part II Simulation Centre', 'Examination & learning resources', 'A practice interface with timed sessions, question navigation, review, submission and result analysis.', { fit: true,
    points: ['Timed practice sessions', 'Question navigation and review', 'Submission and result analysis'],
    note: 'A practice simulation for learning. It is not an official DGCA examination portal, and it is not endorsed by the regulator.' }),
  R('1', 'F1-09', 'F109', 'Question Practice Centre', 'Examination & learning resources', 'Topic-wise, chapter-wise and subject-wise practice, timed tests and performance analytics.', { fit: true,
    points: ['Topic-, chapter- and subject-wise practice', 'Timed tests', 'Performance analytics'] }),
  R('1', 'F1-10', 'F110', 'CPL & ATPL Question Bank', 'Examination & learning resources', 'Structured question practice, organised by licence level and subject.', {
    points: ['Organised by licence level', 'Organised by subject'] }),
  R('1', 'F1-11', 'F111', 'PAQ Archive', 'Examination & learning resources', 'Previously Attempted Questions, organised by subject, session or year where verified.', {
    points: ['By subject', 'By session or year, where verified'] }),
  R('1', 'F1-12', 'F112', 'Study Material Library', 'Examination & learning resources', 'E-books, PDFs, notes, reference resources, sample previews and access or purchase options.', { fit: true,
    points: ['E-books and PDFs', 'Notes and reference resources', 'Sample previews', 'Access and purchase options'] }),

  // ---- second floor
  R('2', 'F2-01', 'F201', 'Cadet Programme Hub', 'Cadet programme', 'The cadet pathway: an overview, eligibility, the stages and how to prepare.', { fit: true, points: ['Pathway overview', 'Eligibility', 'Selection stages', 'Preparation guidance'] }),
  R('2', 'F2-02', 'F202', 'Airline Selection Centre', 'Cadet programme', 'Airline-wise programme information and guidance on each selection process.', { points: ['Airline-wise programme information', 'Selection-process guidance'] }),
  R('2', 'F2-03', 'F203', 'Aptitude & Psychometric Lab', 'Cadet programme', 'Aptitude exercises, psychometric practice and familiarisation with the assessments.', { fit: true, points: ['Aptitude exercises', 'Psychometric practice', 'Assessment familiarisation'] }),
  R('2', 'F2-04', 'F204', 'Interview Preparation Room', 'Cadet programme', 'Preparation for HR, personal and technical interviews.', { fit: true, points: ['HR interviews', 'Personal interviews', 'Technical interviews'] }),
  R('2', 'F2-05', 'F205', 'Group Discussion Room', 'Cadet programme', 'Communication practice, group discussion exercises and feedback.', { points: ['Communication practice', 'Group discussion exercises', 'Feedback'] }),
  R('2', 'F2-06', 'F206', 'Cadet Question Bank', 'Cadet programme', 'Practice material and question sets for the selection stages.', { fit: true, points: ['Practice material', 'Question sets by selection stage'] }),
  R('2', 'F2-07', 'F207', 'Airbus A320 Simulator', 'Simulator & type rating', 'A320 simulator-related services: familiarisation or training details, as applicable.', { fit: true,
    points: ['A320 simulator familiarisation', 'Training details, as applicable'], sim: true }),
  R('2', 'F2-08', 'F208', 'Boeing B737 Simulator', 'Simulator & type rating', 'B737 simulator-related services: familiarisation or training details, as applicable.', { fit: true,
    points: ['B737 simulator familiarisation', 'Training details, as applicable'], sim: true }),
  R('2', 'F2-09', 'F209', 'Aircraft Familiarisation Centre', 'Simulator & type rating', 'Cockpit layout, instruments, aircraft systems and general familiarisation.', { fit: true, points: ['Cockpit layout', 'Instruments', 'Aircraft systems'] }),
  R('2', 'F2-10', 'F210', 'Type Rating Preparation Centre', 'Simulator & type rating', 'The type-rating preparation pathway, its requirements and our service details.', { points: ['The preparation pathway', 'Requirements', 'Service details'], sim: true }),
  R('2', 'F2-11', 'F211', 'Technical & Procedures Room', 'Simulator & type rating', 'Aircraft technical learning, SOP-related learning and familiarisation with procedures.', { points: ['Aircraft technical learning', 'SOP-related learning', 'Procedures familiarisation'] }),
  R('2', 'F2-12', 'F212', 'Type Rating Question Bank', 'Simulator & type rating', 'Practice questions and learning resources for type-rating preparation.', { points: ['Practice questions', 'Learning resources'] }),
  R('2', 'F2-13', 'F213', 'Airline Interview Centre', 'Airline preparation', 'An overview of airline selection and preparation for its interviews.', { points: ['Airline selection overview', 'Interview preparation'] }),
  R('2', 'F2-14', 'F214', 'Technical Interview Room', 'Airline preparation', 'Technical question practice and aircraft knowledge preparation.', { points: ['Technical question practice', 'Aircraft knowledge'] }),
  R('2', 'F2-15', 'F215', 'HR & Personality Assessment Room', 'Airline preparation', 'HR interview practice, communication and professional presentation.', { points: ['HR interview practice', 'Communication', 'Professional presentation'] }),
  R('2', 'F2-16', 'F216', 'Airline Preparation Question Bank', 'Airline preparation', 'Organised question practice for airline selection preparation.', { points: ['Organised question practice'] }),

  // ---- third floor
  R('3', 'F3-01', 'F301', 'India Flight Training', 'Global Flight Training Centre', 'Flight-training pathways in India, the schools available and admission guidance.', { fit: true, points: ['Training pathways', 'Available schools', 'Admission guidance'] }),
  R('3', 'F3-02', 'F302', 'USA Flight Training', 'Global Flight Training Centre', 'Training pathways in the USA, school information and the requirements that apply.', { points: ['Training pathways', 'School information', 'Requirements'] }),
  R('3', 'F3-03', 'F303', 'South Africa Flight Training', 'Global Flight Training Centre', 'Training pathways in South Africa and what to consider about licensing.', { points: ['Training pathways', 'Licensing considerations'] }),
  R('3', 'F3-04', 'F304', 'International FTO Directory', 'Global Flight Training Centre', 'Other destinations, and verified profiles of flight-training organisations.', { fit: true, points: ['Other destinations', 'Verified FTO profiles'] }),
  R('3', 'F3-05', 'F305', 'Flight School Comparison', 'Global Flight Training Centre', 'Compare location, fleet, training pathway, estimated costs and requirements.', { points: ['Location', 'Aircraft fleet', 'Training pathway', 'Estimated costs and requirements'] }),
  R('3', 'F3-06', 'F306', 'International Admission Centre', 'Global Flight Training Centre', 'Enquiries, guidance on documents and coordination of admissions.', { fit: true, points: ['Enquiries', 'Documentation guidance', 'Admission coordination'] }),
  R('3', 'ATC', 'ATC', 'ATC Tower', 'Airside experience', 'A panoramic tower over the airfield, for learning: aircraft and runway identification, taxiway navigation, watching movements, basic phraseology and simple traffic challenges.', { fit: true, status: 'planned',
    points: ['Aircraft identification', 'Runway and taxiway identification', 'Observing aircraft movement', 'Basic phraseology scenarios'],
    note: 'An educational experience. It is not an operational air-traffic-control system.' }),
  R('3', 'HGR', 'HGR', 'Hangar & Aircraft Explorer', 'Airside experience', 'Aircraft types, exterior features, cockpit views, basic specifications and how aircraft systems work.', { fit: true, status: 'planned',
    points: ['Aircraft types', 'Exterior features', 'Cockpit views', 'Basic specifications'] }),
  R('3', 'FX', 'FX', 'Flight Experience Zone', 'Airside experience', 'Aircraft explorer, cockpit familiarisation, a flight experience, a landing challenge, an ATC challenge, aircraft identification and the aviation quiz arena.', { status: 'planned',
    points: ['Aircraft Explorer', 'Cockpit Familiarisation', 'Flight Experience', 'Landing Challenge', 'ATC Challenge', 'Aircraft Identification', 'Aviation Quiz Arena'],
    note: 'Educational experiences and games: not operational flight training.' }),
];

/* Rooms merged into one (a door, a page with a section for each of the blueprint's rooms in it). The merged room takes
   the first one's code for its door, and lists all of them on its page. */
const MERGES = [
  { id: 'G03', name: 'About AviationSpot360', codes: ['G-03', 'G-04', 'G-05'], status: 'live', sub: 'Our story, why us, testimonials',
    info: 'Where AviationSpot360 came from, what sets it apart, and what our students say.' },
  { id: 'F103', name: 'Recorded Learning', codes: ['F1-03', 'F1-04', 'F1-07'], group: 'Recorded learning', sub: 'CPL, ATPL and self-study recordings',
    info: 'Recorded CPL and ATPL course modules and recorded self-study guidance: sample lectures, access and package details.' },
  { id: 'F109', name: 'Question Practice & PAQ Centre', codes: ['F1-09', 'F1-10', 'F1-11'], group: 'Examination & learning resources', sub: 'Practice tests, question bank, PAQs',
    info: 'Topic-wise practice and timed tests, the CPL and ATPL question bank and the archive of previously attempted questions.' },
  { id: 'F201', name: 'Cadet Selection Centre', codes: ['F2-01', 'F2-02'], group: 'Cadet programme', sub: 'Cadet pathways, airline selections',
    info: 'The cadet pathway from eligibility to selection, airline by airline.' },
  { id: 'F204', name: 'Interview & Assessment Centre', codes: ['F2-04', 'F2-05', 'F2-13', 'F2-14', 'F2-15'], group: 'Cadet & airline preparation', sub: 'Interviews, group discussion, HR',
    info: 'Preparation for every stage of a selection: HR, personal and technical interviews, group discussion and personality assessment.' },
  { id: 'F206', name: 'Question Banks', codes: ['F2-06', 'F2-12', 'F2-16'], group: 'Question practice', sub: 'Cadet, type rating, airline prep',
    info: 'Practice question sets for cadet selection, type-rating preparation and airline preparation, in one place.' },
  { id: 'F209', name: 'Type Rating Preparation Centre', codes: ['F2-09', 'F2-10', 'F2-11'], group: 'Simulator & type rating', sub: 'Aircraft familiarisation, procedures',
    info: 'Aircraft familiarisation, technical and procedures learning, and the type-rating preparation pathway.' },
  { id: 'F301', name: 'Flight Training Abroad', codes: ['F3-01', 'F3-02', 'F3-03'], group: 'Global Flight Training Centre', sub: 'India, USA, South Africa',
    info: 'Flight-training pathways country by country: India, the USA and South Africa.' },
  { id: 'F304', name: 'FTO Directory & Comparison', codes: ['F3-04', 'F3-05'], group: 'Global Flight Training Centre', sub: 'Verified schools, side by side',
    info: 'Verified profiles of flight-training organisations, and a side-by-side comparison of location, fleet, pathway, costs and requirements.' },
  { id: 'HGR', name: 'Airside Experience Zone', codes: ['HGR', 'FX'], group: 'Airside experience', status: 'planned', sub: 'Hangar explorer, flight experiences',
    info: 'The hangar’s aircraft explorer and the flight experience zone: aircraft, cockpits, landing and ATC challenges and the aviation quiz arena.' },
];
/** the rooms the site shows: the blueprint's, with the merged ones folded into one each (their `parts`) */
export const ROOMS = [];
for (const r of BLUEPRINT) {
  const m = MERGES.find((q) => q.codes.includes(r.code));
  if (!m) { ROOMS.push(r); continue; }
  let head = ROOMS.find((q) => q.id === m.id);
  if (!head) {
    const { codes, ...rest } = m;
    head = { ...r, points: null, note: null, sim: false, status: 'enquire', ...rest, code: codes[0], codes, parts: [] };
    ROOMS.push(head);
  }
  head.parts.push(r);
  if (r.sim) head.sim = true;
}
/** one of the blueprint's rooms by its code (merged or not) */
export const partByCode = (code) => BLUEPRINT.find((r) => r.code === code);

/** a room by its site id (the first of the blueprint's rooms that share it) */
export const roomById = (id) => ROOMS.find((r) => r.id === id);
export const floorOf = (id) => roomById(id)?.floor;

const STATUS = { live: 'Available now', enquire: 'Details on enquiry', planned: 'Coming soon' };
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** the page of a room that has none written by hand: the blueprint's room-page structure (overview, what you'll
 *  find, service details, FAQs, enquire), its status said plainly */
export function roomPageHTML(r) {
  if (r.page) return ownPageHTML(r);
  const fl = FLOORS_INFO.find((f) => f.key === r.floor), codes = (r.codes ?? ROOMS.filter((q) => q.id === r.id).map((q) => q.code)).join(' · ');
  const parts = (r.parts || []).map((p) => `
        <h3 class="rp-part__title"><span>${esc(p.code)}</span> ${esc(p.name)}${p.status === 'planned' && r.status !== 'planned' ? ' <em class="rp-soon">Coming soon</em>' : ''}</h3>
        <p>${esc(p.info)}</p>
        ${p.points ? `<ul class="rp-cards">${p.points.map((t) => `<li><strong>${esc(t)}</strong></li>`).join('')}</ul>` : ''}
        ${p.note ? `<p class="rp-note">${esc(p.note)}</p>` : ''}`).join('');
  const points = (r.points || []).map((p) => `<li><strong>${esc(p)}</strong></li>`).join('');
  const sim = r.sim ? '<p class="rp-note">We say clearly, for each service, whether it is online preparation, simulator familiarisation, actual simulator training or approved type-rating training, who provides it, where, and what is included.</p>' : '';
  const faqs = [
    ['Is this available now?', r.status === 'live' ? 'Yes. Ask us for the current batches and dates.' : r.status === 'planned' ? 'Not yet: it is planned, and this page will say when it opens.' : 'Ask us: the format, dates, fees and inclusions are shared on enquiry.'],
    ['Who delivers it?', 'We say on enquiry whether it is delivered by AviationSpot360 directly or through a partner, and what each is responsible for.'],
    ['Does it guarantee a job, a selection or a licence?', 'No. We help you prepare; no one can promise a job, a cadet selection, an admission or an examination result.'],
  ];
  return `
      <div class="rp-hero rp-hero--plain" data-hero="${esc(r.id)}">
        <div class="rp-hero__text">
          <p class="rp-eyebrow">${esc(fl.label)} · ${esc(codes)}${r.group ? ' · ' + esc(r.group) : ''}</p>
          <h1 tabindex="-1" class="rp-title">${esc(r.name)}</h1>
          <p class="rp-lede">${esc(r.info)}</p>
          <p class="rp-status rp-status--${r.status}">${STATUS[r.status]}</p>
        </div>
      </div>
      <div class="rp-body">
        ${r.help ? helpHTML() : ''}
        ${parts ? `<h2>What’s inside</h2><div class="rp-parts">${parts}</div>` : ''}
        ${points ? `<h2>What you’ll find here</h2><ul class="rp-cards">${points}</ul>` : ''}
        ${r.note ? `<p class="rp-note">${esc(r.note)}</p>` : ''}${sim}
        <h2>Course and service details</h2>
        <p>Eligibility, scope, duration, inclusions and how it is delivered${r.status === 'planned' ? ' will be published here when it opens' : ' are shared when you enquire, for the batch or service you’re interested in'}.</p>
        <h2>Questions</h2>
        <dl class="rp-faq">${faqs.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('')}</dl>
        ${r.help ? '' : `<p><button type="button" class="rp-enquire" data-enquire="${esc(r.code)} ${esc(r.name)}">Enquire about ${esc(r.name)}</button></p>`}
      </div>`;
}
/** the pages of the Careers room and the Sponsors & Partners room: who or what we're looking for, then a form */
function ownPageHTML(r) {
  const fl = FLOORS_INFO.find((f) => f.key === r.floor), jobs = r.page === 'careers';
  const cards = (list) => `<ul class="rp-cards">${list.map(([t, d]) => `<li><strong>${esc(t)}</strong>${esc(d)}</li>`).join('')}</ul>`;
  const list = (items, none) => (items.length ? cards(items.map((o) => [o.title ?? o.name, o.info])) : `<p>${none}</p>`);
  const options = (jobs ? CAREER_AREAS : SPONSOR_WAYS).map(([t]) => `<option>${esc(t)}</option>`).join('') + (jobs ? '<option>Something else</option>' : '<option>Not sure yet</option>');
  const faqs = jobs ? [
    ['There’s no opening for what I do. Should I still write?', 'Yes. Tell us what you do and we’ll have your details when something fits.'],
    ['Do I need to be a pilot?', 'Not for every role. Teaching and mentoring call for aviation knowledge; support, media and technology don’t.'],
    ['What should I send?', 'A few lines about yourself, your experience, and any licence or qualification that matters for the work. Please don’t send identity documents or licence copies at this stage.'],
  ] : [
    ['Who can come forward?', 'Anyone who likes the work we do: individuals, former students, companies, flight schools and other organisations.'],
    ['Does it have to be money?', 'No. Your time, equipment, study material or a guest session can help just as much.'],
    ['What happens after I write?', 'We talk first: what you’d like to support, how it would be used and whether you’d like to be named. Nothing is agreed, and no payment is taken, on this page.'],
  ];
  return `
      <div class="rp-hero rp-hero--plain" data-hero="${esc(r.id)}">
        <div class="rp-hero__text">
          <p class="rp-eyebrow">${esc(fl.label)} · ${esc(r.code)}</p>
          <h1 tabindex="-1" class="rp-title">${jobs ? 'Work with us' : 'Stand behind the next generation of pilots'}</h1>
          <p class="rp-lede">${esc(r.info)}</p>
        </div>
      </div>
      <div class="rp-body">
        <h2>${jobs ? 'Where you could fit in' : 'Ways to support us'}</h2>
        ${cards(jobs ? CAREER_AREAS : SPONSOR_WAYS)}
        <h2>${jobs ? 'Current openings' : 'Our supporters'}</h2>
        ${jobs ? list(OPENINGS, 'No openings are listed right now. You’re welcome to introduce yourself all the same.')
    : list(PARTNERS, 'This wall is waiting for its first names. Yours could be one of them.')}
        <h2>${jobs ? 'Introduce yourself' : 'Come forward'}</h2>
        ${enquiryForm(jobs ? 'Careers' : 'Sponsorship', `
          <label>${jobs ? 'I’d like to work in' : 'I’d like to help with'}<select name="service">${options}</select></label>
          <label>Your name<input name="name" autocomplete="name" required></label>
          ${jobs ? '' : '<label>Organisation, if any<input name="organisation" autocomplete="organization"></label>'}
          <label>Email or phone<input name="contact" autocomplete="email" required></label>
          ${jobs ? '<label>Your experience, in a line or two<textarea name="experience" rows="3"></textarea></label>' : ''}
          <label>${jobs ? 'Why AviationSpot360?' : 'What you have in mind'}<textarea name="message" rows="4"></textarea></label>`, jobs ? 'Send introduction' : 'Send message')}
        <h2>Questions</h2>
        <dl class="rp-faq">${faqs.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('')}</dl>
      </div>`;
}
/** an enquiry form: main.js opens an email to CONTACT with what was filled in; shut until there's an address */
function enquiryForm(kind, fields, button) {
  const has = !!CONTACT.email;
  return `<form class="rp-form" data-enquiry-form="${esc(kind)}">${fields}
          <button type="submit"${has ? '' : ' disabled'}>${esc(button)}</button>
          ${has ? '<p class="rp-note">This opens an email with your answers filled in. You can add to it before you send it.</p>' : '<p class="rp-note">This form opens soon: the contact details are being added.</p>'}
        </form>`;
}
function helpHTML() {
  const has = CONTACT.email || CONTACT.phone;
  return `
        <h2>Enquire or enrol</h2>
        <form class="rp-form" data-enquiry-form>
          <label>What it’s about<select name="service">${ROOMS.filter((r, i, a) => a.findIndex((q) => q.id === r.id && q.code === r.code) === i && !r.help).map((r) => `<option>${esc(r.code)} ${esc(r.name)}</option>`).join('')}<option>Something else</option></select></label>
          <label>Your name<input name="name" autocomplete="name" required></label>
          <label>Email or phone<input name="contact" autocomplete="email" required></label>
          <label>Your message<textarea name="message" rows="4"></textarea></label>
          <button type="submit"${has ? '' : ' disabled'}>Send enquiry</button>
          ${has ? '' : '<p class="rp-note">Enquiries open soon: the contact details are being added.</p>'}
        </form>`;
}
