// Rules for a course before it is stored. Courses are written by hand, so every
// mistake must be caught here before a user can see it.

const COUNTRIES = ['IN'];
const LANGUAGES = ['hi', 'hi-en', 'en']; // hi-en is Hinglish
const READING_TYPES = ['OFFICIAL', 'NOTES', 'ARTICLE', 'BOOK'];
const VIDEO_KINDS = ['MAIN', 'DEEPER'];
// Same values as the EducationLevel enum, so a track can be compared to a post.
const LEVELS = ['TENTH', 'TWELFTH', 'DIPLOMA', 'BACHELORS', 'MASTERS', 'PHD'];

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '';
const isSlug = (value: unknown) =>
  typeof value === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
const isUrl = (value: unknown) =>
  typeof value === 'string' &&
  URL.canParse(value) &&
  new URL(value).protocol === 'https:' &&
  new URL(value).hostname.includes('.');
// Round-tripping rejects days that do not exist, such as 30 February.
const isDate = (value: unknown) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);
const isCount = (value: unknown) =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value > 0 &&
  value <= 2_147_483_647;

/**
 * Returns every problem found; an empty list means the data may be used.
 * Practice ids are section and section--topic keys scoped to the mock exam.
 */
export function governmentPrepErrors(
  data: unknown,
  bank: ReadonlySet<string> | ((exam: string | null) => ReadonlySet<string>),
): string[] {
  const errors: string[] = [];
  const check = (ok: boolean, message: string) => {
    if (!ok) errors.push(message);
  };
  // A misspelt or missing field is an error, never a silent default.
  const fields = (value: unknown, names: string, where: string): Row => {
    const row = isRow(value) ? value : {};
    const wanted = names.split(' ');
    for (const name of wanted) check(name in row, `${where}: missing ${name}`);
    for (const name of Object.keys(row))
      check(wanted.includes(name), `${where}: unknown field ${name}`);
    return row;
  };
  const rows = (value: unknown, where: string): unknown[] => {
    check(Array.isArray(value), `${where}: must be a list`);
    return Array.isArray(value) ? value : [];
  };
  const label = (value: unknown) => (typeof value === 'string' ? value : '?');
  const unique = (seen: Set<unknown>, value: unknown, where: string) => {
    check(!seen.has(value), `${where}: duplicate ${label(value)}`);
    seen.add(value);
  };

  const root = fields(data, 'names tracks', 'file');
  const names = isRow(root.names) ? root.names : {};
  const ids = new Set<unknown>();
  const paths: string[] = [];

  const tracks = rows(root.tracks, 'tracks');
  check(tracks.length > 0, 'file: no tracks');
  for (const item of tracks) {
    const track = fields(
      item,
      'id country family exam branch level aliases published syllabus practiceExamKey paperExamKey orderNote subjects',
      'track',
    );
    const at = `track ${label(track.id)}`;
    check(isSlug(track.id), `${at}: bad id`);
    unique(ids, track.id, at);
    check(COUNTRIES.includes(track.country as string), `${at}: bad country`);
    check(LEVELS.includes(track.level as string), `${at}: bad level`);
    check(typeof track.published === 'boolean', `${at}: bad published`);
    check(rows(track.aliases, `${at} aliases`).every(isText), `${at}: alias`);
    check(
      track.practiceExamKey === null || isSlug(track.practiceExamKey),
      `${at}: bad practiceExamKey`,
    );

    check(
      track.paperExamKey === null || isSlug(track.paperExamKey),
      `${at}: bad paperExamKey`,
    );
    // A practice link with no questions behind it would open an empty page.
    const exam =
      typeof track.practiceExamKey === 'string' ? track.practiceExamKey : null;
    const practice = typeof bank === 'function' ? bank(exam) : bank;
    if (exam) check(practice.size > 0, `${at}: no questions for ${exam}`);
    const checkPractice = (
      list: unknown,
      where: string,
      kind: 'section' | 'topic',
    ) => {
      for (const id of rows(list, `${where} practice`))
        check(
          exam !== null &&
            typeof id === 'string' &&
            id.includes('--') === (kind === 'topic') &&
            practice.has(id),
          `${where}: no questions for ${label(id)}`,
        );
    };

    // The address is family/exam/branch with empty levels left out.
    check(track.family !== null, `${at}: family is required`);
    const parts = [track.family, track.exam, track.branch].filter(
      (part) => part !== null,
    );
    for (const part of parts) {
      check(isSlug(part), `${at}: bad address part ${label(part)}`);
      check(isText(names[label(part)]), `${at}: no name for ${label(part)}`);
    }
    paths.push(`${label(track.country)}/${parts.map(label).join('/')}`);

    const syllabus = fields(
      track.syllabus,
      'year url checkedOn',
      `${at} syllabus`,
    );
    check(isCount(syllabus.year), `${at}: bad syllabus year`);
    check(isUrl(syllabus.url), `${at}: bad syllabus url`);
    check(isDate(syllabus.checkedOn), `${at}: bad checkedOn`);

    check(isText(track.orderNote), `${at}: no orderNote`);

    // Videos sit on a topic, or on the subject when it has no topics.
    // Kept short on purpose: a long reading list stops students starting.
    const checkReading = (list: unknown, where: string) => {
      const links = rows(list, `${where} reading`);
      check(links.length <= 3, `${where}: at most 3 reading links`);
      const urls = new Set<unknown>();
      for (const item of links) {
        const link = fields(item, 'type title source url', `${where} reading`);
        check(
          READING_TYPES.includes(link.type as string),
          `${where}: bad type`,
        );
        check(isText(link.title), `${where}: link without title`);
        check(isText(link.source), `${where}: no source`);
        check(isUrl(link.url), `${where}: bad url`);
        unique(urls, link.url, where);
      }
    };

    // Notes are a glance, not an article, so every part has a length limit.
    const short = (value: unknown, max: number) =>
      isText(value) && (value as string).length <= max;
    const checkNotes = (value: unknown, where: string) => {
      if (value === null) return;
      const notes = fields(value, 'why master watch', `${where} notes`);
      check(short(notes.why, 200), `${where}: why is too long or empty`);
      const master = rows(notes.master, `${where} master`);
      check(
        master.length > 0 &&
          master.length <= 8 &&
          master.every((item) => short(item, 60)),
        `${where}: master needs 1 to 8 short points`,
      );
      if (notes.watch === null) return;
      // A warning without a source is just our opinion, so it is refused.
      const watch = fields(notes.watch, 'text source url', `${where} watch`);
      check(
        short(watch.text, 160) && isText(watch.source) && isUrl(watch.url),
        `${where}: bad warning`,
      );
    };

    const checkVideos = (list: unknown, where: string): boolean => {
      const videoIds = new Set<unknown>();
      let hasMain = false;
      for (const clip of rows(list, `${where} videos`)) {
        const video = fields(
          clip,
          'youtubeId title language minutes kind',
          `${where} video`,
        );
        check(
          typeof video.youtubeId === 'string' &&
            /^[A-Za-z0-9_-]{11}$/.test(video.youtubeId),
          `${where}: bad youtubeId`,
        );
        unique(videoIds, video.youtubeId, where);
        check(isText(video.title), `${where}: video without title`);
        check(
          LANGUAGES.includes(video.language as string),
          `${where}: bad language`,
        );
        check(isCount(video.minutes), `${where}: bad minutes`);
        check(VIDEO_KINDS.includes(video.kind as string), `${where}: bad kind`);
        hasMain ||= video.kind === 'MAIN';
      }
      return hasMain;
    };

    // List order is the suggested study order.
    const keys = new Set<unknown>();
    for (const entry of rows(track.subjects, `${at} subjects`)) {
      const subject = fields(
        entry,
        'key title marks needs syllabusUrl practiceSections topics videos reading',
        `${at} subject`,
      );
      const here = `${at} subject ${label(subject.key)}`;
      check(isSlug(subject.key), `${here}: bad key`);
      check(isText(subject.title), `${here}: no title`);
      check(
        subject.marks === null || isCount(subject.marks),
        `${here}: bad marks`,
      );
      check(
        rows(subject.needs, `${here} needs`).every((key) => keys.has(key)),
        `${here}: needs must name earlier subjects`,
      );
      unique(keys, subject.key, here);
      check(isUrl(subject.syllabusUrl), `${here}: bad syllabusUrl`);

      checkPractice(subject.practiceSections, here, 'section');
      checkReading(subject.reading, here);
      let hasMain = checkVideos(subject.videos, here);
      const topicKeys = new Set<unknown>();
      for (const child of rows(subject.topics, `${here} topics`)) {
        const topic = fields(
          child,
          'key title official practice videos reading notes',
          `${here} topic`,
        );
        const where = `${here} topic ${label(topic.key)}`;
        check(isSlug(topic.key), `${where}: bad key`);
        unique(topicKeys, topic.key, where);
        check(isText(topic.title), `${where}: no title`);
        // null means the exam publishes no wording for this topic.
        check(
          topic.official === null || isText(topic.official),
          `${where}: bad official text`,
        );
        checkPractice(topic.practice, where, 'topic');
        checkReading(topic.reading, where);
        checkNotes(topic.notes, where);
        hasMain = checkVideos(topic.videos, where) || hasMain;
      }
      check(!track.published || hasMain, `${here}: published without video`);
    }
    check(keys.size > 0, `${at}: no subjects`);
  }

  // Two tracks cannot share an address, and a track cannot also be a menu.
  for (const [index, path] of paths.entries())
    check(
      !paths.some(
        (other, i) =>
          i !== index && (other === path || other.startsWith(`${path}/`)),
      ),
      `address clash: ${path}`,
    );
  return errors;
}
