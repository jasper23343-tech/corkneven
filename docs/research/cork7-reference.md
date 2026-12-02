# Cork7: design reference for an original freestyle-ski game

*Public-source research checked December 1, 2026; no hands-on physics measurements. Cork7 changes frequently: older store descriptions and guides conflict with newer patches. Inferences and proposed design lessons are marked **(inferred)**.*

## 1. Overview

- **Developer:** Johansen & Co.; the App Store credits Robin Johansen. **Platforms:** browser, downloadable Mac/Windows apps, and iPhone/iPad. Browser rendering uses Three.js. [Purchase terms](https://cork7.com/terms), [desktop downloads](https://cork7.com/download), [App Store](https://apps.apple.com/us/app/cork7/id6820956758), [credits](https://cork7.com/credits)
- **Release:** Apple’s history lists version 1.0 on October 22, 2026. The browser game predates that: official September 16 notes announce its change of name from Whiteout to Cork7. A definitive first browser-release date was not found. [App Store history](https://apps.apple.com/us/app/cork7/id6820956758), [patch notes](https://cork7.com/updates)
- **Monetisation:** free play; optional POW currency purchases fund cosmetics and the seasonal paid reward track. Purchased equipment explicitly changes appearance, never handling. [Purchase terms](https://cork7.com/terms)
- **Player response:** individual App Store reviews praise its enjoyable, soothing skiing once learned. Complaints include multiplayer disconnections, ranked departures incurring penalties, difficulty moving from a stop, and mobile graphics. These are anecdotes, not a representative survey. [Player reviews](https://apps.apple.com/us/app/cork7/id6820956758)
- An independent, explicitly limited solo review praises readable terrain and understandable scoring. I found no sufficiently attributable Reddit or accessible Discord discussion to establish broader community consensus. [Independent review](https://cork7.org/review/)

## 2. Controls & input

- **Keyboard defaults:** A/D carve on snow and spin airborne; W poles/tucks and frontflips; S brakes and backflips; horizontal arrows roll; Space holds a charge and releases a pop. Shift/Q/E select mute/tail/Japan grabs. B prepares a butter; F skips the gondola; R restarts; Esc/P opens menus. [Official controls](https://cork7.com/how-to-play)
- **Compositional tricks:** spin + S produces a cork, spin + W a bio, spin + horizontal roll a flatspin. Releasing rotation prepares the landing. Charged takeoffs rotate faster; no published input-buffer or coyote-time duration was found. [Official controls](https://cork7.com/how-to-play)
- **Expanded grabs:** up to nine equipped ski grabs; Shift/Q/E operate the first three and 1–6 the extras. Keys and mouse buttons can be rebound; controllers cycle grab groups. [Grab reference](https://cork7.co/grabs)
- **Controller:** Xbox/PlayStation support includes steering, air roll, pop, grabs, braking and menu actions, with rebinding. **Touch:** a left movement stick and right trick buttons support sliding between inputs; layouts are adjustable. Older button lists include currently paused tricks. [Official controls](https://cork7.com/how-to-play), [touch guide](https://cork7.org/guides/how-to-play/), [App Store](https://apps.apple.com/us/app/cork7/id6820956758)

## 3. Physics & feel

- **Speed and pop:** downhill acceleration, tuck, braking and charged pop are documented; kickers can launch the skier automatically. Absolute speed ranges, jump impulse, gravity and degrees-per-second rotation values were not found. [Official controls](https://cork7.com/how-to-play)
- **Air control:** a documented full-pop bonus adds 10% to ungrabbed rotation speed. Holding Down at takeoff selects a half-speed “chill” air. Auto Landing can assist alignment after releasing rotation; it can be disabled. [Air-control reference](https://cork7.co/how-to-cork), [settings reference](https://cork7.co/settings)
- **Landing grades:** “STOMPED” requires skis/board within 17° of the line, body over them, and more than 0.65 seconds airborne. “SAVED IT” retains reduced points for sideways or leaning landings. Body-first or flat-impact crashes lose the line. These are judging descriptions, not a complete collision specification. [Official judging sheet](https://cork7.com/judging)
- **Rails:** riding or landing onto a rail engages forward travel; braking does not stop it. A/D rotates the slide, and holding/releasing Space exits with momentum. Exact capture radius, lock-on strength and any balance-failure threshold were not found; no manual balance-meter system is established. Box-specific rules are also insufficiently documented. [Official controls](https://cork7.com/how-to-play)
- **Recovery:** patches describe quicker get-ups and less punishment for light falls. A documented two-second restart hold returns to the summit; a reset-position action exists in the pause menu. Exact automatic recovery timing remains unknown. [Patch notes](https://cork7.com/updates)

## 4. Trick & scoring system

- **Naming follows completed motion:** backward off-axis tricks are corks, forward ones bios, and shoulder-flat rotations flatspins. Double/triple/quad describe repeated inversions or off-axis cycles; switch prefixes the name and grabs follow it. Rodeo/misty are currently paused despite older guides listing them. [Trick reference](https://cork7.co/how-to-cork)
- **Rotation curve:** base points are `2,000 × turns²`: 360 = 2,000; 720 = 8,000; 1080 = 18,000. Combined ordinary spins/flips use the larger rotation count rather than adding both. Inversions and switch add bonuses. [Official judging sheet](https://cork7.com/judging)
- **Grabs:** minimum qualifying hold is 0.25 seconds; one second earns the full 25% rotation bonus. Second/third distinct grabs raise this to ×1.30/×1.35. Holds also earn time-based points, making straight airs worthwhile. [Grab reference](https://cork7.co/grabs)
- **Lines:** air → rail → exit air can remain one unbanked sequence; each additional link adds 0.25 to its multiplier. Touching snow banks it. A crash clears the line. Rails pay for duration and quarter-turn swaps/hops. [Official judging sheet](https://cork7.com/judging)
- **Variety and feedback:** repeats among the last three landed tricks pay 70%, 45%, then 30%. Opposite direction or switch counts as different; extra degrees or grabs alone do not. Repeat points turn yellow and explain the reduction. [Official judging sheet](https://cork7.com/judging)

## 5. Map / park design

- **Distinct terrain identities:** The Yard is an open mixed park; APEX concentrates large kickers and precision landings; Forest Line combines jumps with woodland rails; Shirakumo uses powder faces and natural drops. Published lengths span roughly 1–4 km for these parks. [Official overview](https://cork7.com/about)
- **Feature families:** village hips, rails and gaps appear in Bellevue; Birk adds rooftops, snow quarterpipes, neighbourhood rails and traffic hazards. Rebuilt Big Air has three major kickers; rebuilt Aspen Pipe has 18 m walls and measures 52 m lip-to-lip. These supersede older single-kicker/smaller-pipe descriptions. [Season 03 reference](https://cork7.co/season-3)
- **Pacing:** contrasting open parks, concentrated big-air courses and wooded routes suggests different rhythms of setup, commitment and recovery **(inferred)**. Published feature totals do not establish exact spacing, rest-section lengths or typical course width. [Official overview](https://cork7.com/about)
- **Shape and atmosphere:** alpine descents, forest corridors, village streets and a pipe provide different navigation demands **(inferred)**. Day, sunset and night lighting vary across several parks. [Park directory](https://cork7.org/parks/), [Season 03 reference](https://cork7.co/season-3)
- **Access:** public descriptions present parks as map selections; I found no general solo-map unlock ladder. Ranked access progresses through different maps with rank, which is separate from solo availability. [Official overview](https://cork7.com/about), [rank reference](https://cork7.co/ranks)

## 6. UI / HUD / menus

- **Run HUD:** documented desktop layout places the map bottom-left and speed bottom-right. Phone layout keeps trick information across the top, speed top-left, score/menu top-right, and controls in bottom corners. Trick points animate into the total. [Patch notes](https://cork7.com/updates)
- **Results:** the score card separates tricks/airtime, grabs, rails and stomped landings. [Official judging sheet](https://cork7.com/judging)
- **Main flow:** Basecamp → Solo/Multiplayer → RIDE → park selection. Locker handles clothing/equipment; saved replays and seasonal boards provide return destinations. [Official overview](https://cork7.com/about)
- **Camera options:** first/third person, configurable framing/FOV, speed FOV, camera stiffness/tilt and trick camera; right mouse enables free look. [Settings reference](https://cork7.co/settings)
- **Replay tools:** finish-screen replay, cinematic/free cameras, automatic feature edits and video export. The latest five runs save locally; explicitly saved favourites and the best-run ghost are retained separately and do not transfer between devices. [Replay guide](https://cork7.org/guides/replays/), [official save policy](https://cork7.com/privacy)

## 7. Progression & retention

- **Seasonal collection:** Season 03 has a 100-level pass, free rewards and an optional paid track. Daily full-XP allowances encourage repeat visits; reward details can change by season. [Season 03 reference](https://cork7.co/season-3)
- **Competition:** ranked 1v1/2v2, seasonal ratings and map progression provide longer-term goals. Solo best-run ghosts offer personal competition. [Rank reference](https://cork7.co/ranks), [official save policy](https://cork7.com/privacy)
- **Events:** current notes describe duo cups, invite-only private cups and December Advent quests awarding gear/POW. A guide also documents weekly cups; no permanent general daily/weekly challenge catalogue was verified. [Patch notes](https://cork7.com/updates), [event directory](https://cork7.co/guides)
- **Social retention:** live riding, friends and replay sharing support sessions beyond chasing scores **(inferred)**. [Official overview](https://cork7.com/about)

## 8. Art & audio direction

- **Visual direction:** snowy mountains, dark trees/steel rails and coloured technical clothing form the documented scene vocabulary. A cool environment with contrasting rider colours prioritises readability **(inferred)**. Riders use baggy park clothing, helmets/goggles and relaxed poses. Exact proportions and shader specifications were not found. [Park directory](https://cork7.org/parks/), [patch notes](https://cork7.com/updates)
- **Rendering:** selectable shadow/reflection/snow-detail quality, crisp or golden lighting, and snowfall settings let presentation scale with hardware. [Settings reference](https://cork7.co/settings)
- **Asset distinction:** rider/park assets use Blender and procedural tools; loading illustrations are AI-assisted concepts, explicitly not gameplay screenshots. [Official credits](https://cork7.com/credits)
- **Audio:** official notes describe warm synthwave/chillwave. Credits identify multiple licensed tracks; separate music, wind/snow and effects controls support different listening preferences. [Patch notes](https://cork7.com/updates), [credits](https://cork7.com/credits), [sound settings](https://cork7.co/settings)

## 9. Takeaways for an original game

*Prioritised recommendations; all **(inferred)** from the cited design evidence.*

1. **Make basic airtime accessible:** automatic ramp launches let beginners enjoy terrain before mastering charged pop. [Controls](https://cork7.com/how-to-play)
2. **Compose tricks from a few axes:** steer/spin, pitch and roll offer expressive combinations without dozens of dedicated commands. [Trick reference](https://cork7.co/how-to-cork)
3. **Offer optional landing assistance:** preserve an approachable default and a demanding manual mode. [Settings](https://cork7.co/settings)
4. **Grade imperfect landings:** partial success makes experimentation less punishing while preserving execution rewards. [Judging](https://cork7.com/judging)
5. **Explain every score change:** show bonuses, repeat penalties and lost lines so failures teach. [Scoring reference](https://cork7.co/tricks-and-scoring)
6. **Reward style alongside rotation:** held grabs should make modest tricks satisfying and valuable. [Grab reference](https://cork7.co/grabs)
7. **Reward recent variety:** discourage one-move farming without exhausting trick choices across a long run. [Scoring reference](https://cork7.co/tricks-and-scoring)
8. **Give parks different purposes:** build an open practice park, focused big-air course and terrain-led exploration area. [Park directory](https://cork7.org/parks/)
9. **Tune the camera around takeoffs and landings:** visibility supports confidence and anticipation. [Camera settings](https://cork7.co/settings)
10. **Make replay review immediate:** automatic recording and useful camera defaults turn success into something worth keeping. [Replay guide](https://cork7.org/guides/replays/)
11. **Treat performance as part of feel:** scalable detail and stable frame pacing matter to input confidence. [Settings](https://cork7.co/settings)
12. **Keep progression cosmetic and competition reliable:** protect equal handling, and prioritise connection stability before expanding ranked rewards. [Purchase terms](https://cork7.com/terms), [player reviews](https://apps.apple.com/us/app/cork7/id6820956758)