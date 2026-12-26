import { foldForMatch } from '../../utils/text';

/**
 * Last.fm tags are free text submitted by anyone, so alongside genres they
 * carry artists, years, moods, jokes and slurs. No list of those would ever be
 * complete, but the words genres are made of are few. So a tag is kept only when
 * every word in it is one of these, and at least one names a kind of music.
 */
const words = (list: string) => new Set(list.trim().split(/\s+/));

/** Enough on their own. */
const GENRES = words(`
  acoustic afrobeat afrobeats afrohouse afropiano afropop afroswing alternative
  amapiano ambient americana axe bachata ballad ballads banda bhangra
  bluegrass blues bolero bollywood boogaloo boogie bounce breakbeat breakcore
  britpop chillhop chillout chillstep chillwave chiptune christmas classical
  coldwave corrido corridos country cpop crunk cumbia dance dancehall dancepop
  darkwave deathcore dembow disco dnb downtempo dreampop drill drumstep dub
  dubstep edm electro electroclash electronic electronica electropop
  electroswing emo eurodance europop fado flamenco folk folktronica footwork
  forro funk gabber garage glitch gospel gqom grime grindcore grunge
  happycore hardcore hardstyle hiphop house hyperpop idm indie indiepop
  indierock indietronica instrumental italo jazz jpop jrock jungle kizomba
  kpop krautrock kuduro latin lofi lounge mambo mariachi merengue metal
  metalcore mpb musical musicals neoperreo neopsychedelia norteno opera
  pagode perreo phonk plena plugg pop postpunk psychedelia
  psychedelic psytrance punk rage ragtime ranchera rap rapcore reggae
  reggaeton rnb rock rockabilly rocksteady salsa samba screamo sertanejo
  shoegaze ska skiffle slowcore soca soul soundtrack soundtracks swing
  synthpop synthwave tango techno trance trap triphop turntablism vallenato
  vaporwave worship zouk zydeco
`);

/** The same, for the ones that take two words to say it. */
const GENRE_PHRASES =
  /\b(?:2 step|a cappella|adult contemporary|baltimore club|bass music|big band|big beat|boom bap|bossa nova|bubblegum bass|chill out|city pop|doo wop|drum (?:and|n) bass|easy listening|future bass|hip hop|j pop|jersey club|k pop|lo fi|miami bass|midtempo bass|musica (?:popular )?brasileira|neo perreo|new age|new wave|no wave|philly club|post punk|r and b|r n b|rhythm and blues|rock (?:and|n) roll|singer songwriter|spoken word|trip hop|uk bass)\b/g;

/** Only say which kind, and alone could be a mood, a place or a band. */
const QUALIFIERS = words(`
  abstract acid adult african afro album alt american and anatolian arabic
  art atlanta atmospheric australian avant garde baile baltimore baroque bass
  beach beat beats bedroom big black boom brazilian brasileiro brasileira
  british brit bubblegum canadian celtic chamber chicago chill chipmunk
  christian classic cloud club coast conscious contemporary core cosmic cowpunk
  crossover cuban dark death deep desert detroit digital diva dirty doom dream
  dreamy drone dutch east euro experimental fi freak french fusion
  future gangsta german glam goth gothic greek groove hair hard heartland
  heavy hip honky indian industrial irish island italian jamaican jangle
  japanese jazzy jersey korean latino liquid lo lyrical mainstream math
  medieval melodic memphis mexican miami microtonal minimal
  modern mumble music neo new nigerian noise nordic nu old orchestral
  oriented outlaw piano political post power progressive prog psych puerto
  punjabi retro revival rican roots russian school scottish slacker slow
  smooth soft sophisti south southern space spanish speed stoner street
  surf swamp swedish symphonic synth tech technical teen texas thrash
  traditional tribal tropical turkish twee uk underground urban us vocal west
  york
`);

export function isDescriptiveTag(tag: string): boolean {
  const folded = foldForMatch(tag);
  const rest = folded.replace(GENRE_PHRASES, ' ');
  const left = rest.split(' ').filter(Boolean);

  return (
    (rest !== folded || left.some((word) => GENRES.has(word))) &&
    left.every((word) => GENRES.has(word) || QUALIFIERS.has(word))
  );
}
