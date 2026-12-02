import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { Input, emptyIntents, type InputEdge, type Intents } from '../core/Input';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { PostFX } from '../fx/PostFX';
import { CameraRig, type CameraMode } from '../fx/CameraRig';
import { SkiTrails, SnowSpray } from '../fx/SnowFx';
import { Skier, type SkierEvent } from '../player/Skier';
import { SkierRig, type RigPose } from '../player/SkierRig';
import { TrickSystem, type TrickEvent } from '../player/Tricks';
import { ReplayPlayer, ReplayRecorder, type ReplayData } from '../replay/Replay';
import { SaveStore, type Settings } from '../save/SaveStore';
import { Hud } from '../ui/Hud';
import { Menus } from '../ui/Menus';
import { createSeededRandom } from '../utils/random';
import { getPark, PARKS, type ParkDef } from '../world/parks';
import type { GameAssets } from '../core/Assets';
import { createFarRange, createForest, createObstacles, createParkProps, createSky, sunDirection } from '../world/Scenery';
import { Terrain } from '../world/Terrain';
import { buildTerrainMeshes, createSnowMaterial, updateTerrainLod } from '../world/TerrainMesh';
import { TouchControls } from './TouchControls';
import { installDevProbe } from './devProbe';

type GameState = 'title' | 'parks' | 'playing' | 'paused' | 'results' | 'replay' | 'freecam' | 'submenu';

const SIM_DT = 1 / 120;
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _side = new THREE.Vector3();
const _q = new THREE.Quaternion();

const _focus = new THREE.Vector3();
const _lx = new THREE.Vector3();
const _ly = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _size = new THREE.Vector2();

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 3000);
  private readonly loop = new Loop(
    (dt) => this.update(dt),
    () => this.render(),
  );
  private readonly save = new SaveStore();
  private readonly input = new Input();
  private readonly audio = new AudioEngine();
  private readonly hud = new Hud();
  private readonly menus: Menus;
  private readonly touch: TouchControls;
  private readonly intents: Intents = emptyIntents();
  private rng = createSeededRandom(7);

  private park!: ParkDef;
  private terrain!: Terrain;
  private world = new THREE.Group();
  private terrainGroup = new THREE.Group();
  private sun = new THREE.DirectionalLight();
  private post: PostFX | null = null;
  private shadowExt = 30;
  private shadowSize = 2048;
  private hemi = new THREE.HemisphereLight();
  private skier!: Skier;
  private rig: SkierRig;
  private readonly tricks = new TrickSystem();
  private readonly recorder = new ReplayRecorder();
  private replay: ReplayPlayer | null = null;
  private lastReplay: ReplayData | null = null;
  private spray!: SnowSpray;
  private trails!: SkiTrails;
  private camRig!: CameraRig;
  private replayCams: CameraMode[] = ['chase', 'orbit', 'trackside', 'pov'];
  private replayCamIndex = 0;

  private state: GameState = 'title';
  private submenuReturn: GameState = 'title';
  private accumulator = 0;
  private alpha = 0;
  private manualClock = false;
  private pausedForScreenshot = false;
  private frame = 0;
  private runTime = 0;
  private lockerOpen = false;
  /** Display altitude of y = 0, chosen so the finish sits near 1,850 m. */
  private altitudeBase = 2000;
  private crashes = 0;
  private titleTime = 0;
  private sprayAcc = 0;
  private stateBeforeFree: GameState = 'playing';
  private readonly renderPos = new THREE.Vector3();
  private readonly renderQuat = new THREE.Quaternion();
  private lastEvents: string[] = [];
  private lastLanding = "";
  private stats = { fps: 60, frameMs: 16.7 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly assets: GameAssets = { skier: null, pine: null, snowman: null },
  ) {
    this.renderer = createRenderer(canvas);
    // Draw-call/triangle counters cover every pass of a frame (reset once per frame in render()).
    this.renderer.info.autoReset = false;
    this.scene.add(this.world);
    this.rig = new SkierRig(this.save.data.settings.look.outfit);
    this.rig.setSnowmanModel(assets.snowman);
    if (assets.skier) this.rig.attachModel(assets.skier);
    // Tiny parts (buckles, baskets, grips) don't need their own shadow pass draw.
    this.rig.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const g = o.geometry as THREE.BufferGeometry;
      const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
      o.castShadow = o instanceof THREE.SkinnedMesh || tris > 40;
    });
    this.scene.add(this.rig.root);
    this.scene.add(this.sun, this.sun.target, this.hemi);

    this.menus = new Menus(this.save, {
      ride: (id) => this.startPark(id),
      openParks: () => this.setState('parks'),
      openSettings: (from) => this.openSubmenu('settings', from),
      openControls: (from) => this.openSubmenu('controls', from),
      openPage: (kind) => this.openSubmenu(kind, 'title'),
      lookChanged: (look) => this.applySettings({ ...this.save.data.settings, look }),
      back: () => this.closeSubmenu(),
      resume: () => this.setState('playing'),
      restart: () => this.restartRun(),
      quitToParks: () => this.setState('parks'),
      watchReplay: () => this.lastReplay && this.startReplay(this.lastReplay),
      watchSavedReplay: (id) => this.watchSaved(id),
      saveReplay: () => (this.lastReplay ? this.save.saveReplay(this.lastReplay) : false),
      settingsChanged: (s) => this.applySettings(s),
      resetSave: () => {
        this.save.reset();
        this.applySettings(this.save.data.settings);
      },
      replayCommand: (cmd, value) => this.replayCommand(cmd, value),
      uiSound: (k) => this.audio.ui(k),
    });
    this.touch = new TouchControls(this.input);
    this.hud.onMenu = () => {
      if (this.state === 'playing') this.setState('paused');
    };
    this.hud.onView = () => {
      if (this.state === 'playing') this.toggleView();
    };

    this.input.onEdge((e) => this.onEdge(e));
    window.addEventListener('pointerdown', this.unlockAudio, { once: false });
    window.addEventListener('keydown', this.unlockAudio, { once: false });
    document.addEventListener('visibilitychange', this.onVisibility);

    this.loadPark(PARKS[0].id);
    this.applySettings(this.save.data.settings, false);
    this.setState('title');
    this.installTestHooks();
    document.querySelector('#boot')?.remove();
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.camRig?.dispose();
    this.touch.dispose();
    this.renderer.dispose();
    window.removeEventListener('pointerdown', this.unlockAudio);
    window.removeEventListener('keydown', this.unlockAudio);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private readonly unlockAudio = () => this.audio.unlock();
  private readonly onVisibility = () => {
    if (document.hidden && this.state === 'playing') this.setState('paused');
  };

  // ------------------------------------------------------------ world
  private loadPark(id: string): void {
    const park = getPark(id);
    if (this.park?.id === park.id && this.terrain) return;
    this.park = park;
    // Dispose previous world.
    this.world.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.InstancedMesh) {
        o.geometry.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
    this.world.clear();
    const quality = this.save.data.settings.quality;
    const pal = park.palette;

    this.terrain = new Terrain(park);
    this.altitudeBase = 1850 - this.terrain.height(this.terrain.centerX(park.length), park.length);
    const snowMat = createSnowMaterial(pal.shadowTint);
    this.terrainGroup = buildTerrainMeshes(this.terrain, snowMat, quality);
    this.world.add(this.terrainGroup);
    this.world.add(createForest(this.terrain, quality, this.assets.pine));
    this.world.add(createObstacles(this.terrain, this.assets.pine));
    const props = createParkProps(this.terrain, pal.floodLights);
    this.world.add(props.group);
    const sunDir = sunDirection(pal);
    this.world.add(createSky(pal, sunDir));
    this.world.add(createFarRange(this.terrain, pal.fog));

    this.scene.fog = new THREE.Fog(pal.fog, 120, 1300);
    this.scene.background = new THREE.Color(pal.skyHorizon);
    this.sun.color.set(pal.sunColor);
    this.sun.intensity = pal.sunIntensity;
    this.sun.castShadow = true;
    this.shadowSize = quality === 'high' ? 2048 : 1024;
    this.shadowExt = quality === 'high' ? 30 : 24;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.sun.shadow.mapSize.set(this.shadowSize, this.shadowSize);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 200;
    const ext = this.shadowExt;
    Object.assign(this.sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 2.5;
    // Post-processing only on High.
    if (quality === 'high' && !this.post) this.post = new PostFX(this.renderer, this.scene, this.camera);
    if (quality !== 'high' && this.post) {
      this.post.dispose();
      this.post = null;
    }
    this.post?.setNight(pal.floodLights);
    this.sun.userData.dir = sunDir;
    this.hemi.color.set(pal.hemiSky);
    this.hemi.groundColor.set(pal.hemiGround);
    this.hemi.intensity = pal.hemiIntensity;
    this.renderer.toneMappingExposure = pal.floodLights ? 1.15 : 1.0;

    this.skier = new Skier(this.terrain, (e) => this.onSkierEvent(e), () => this.rng());
    this.spray = new SnowSpray(quality === 'high' ? 1600 : 700, pal.snowTint, () => this.rng());
    this.trails = new SkiTrails(900, pal.shadowTint);
    this.world.add(this.spray.points, this.trails.mesh);
    this.camRig?.dispose();
    this.camRig = new CameraRig(this.camera, this.terrain, this.canvas);
    this.camRig.snap(this.skier.pos, this.skier.vel);
    this.hud.setPark(park.name);
    this.hud.setRoute(this.terrain);
    this.tricks.listeners.length = 0;
    this.tricks.listeners.push((e) => this.onTrickEvent(e));
  }

  private startPark(id: string): void {
    const park = getPark(id);
    if (!this.save.isUnlocked(park)) return;
    this.loadPark(id);
    this.restartRun();
  }

  private restartRun(): void {
    this.rng = createSeededRandom(this.park.seed);
    this.skier.reset();
    this.tricks.reset();
    this.recorder.reset();
    this.spray.clear();
    this.trails.clear();
    this.runTime = 0;
    this.crashes = 0;
    this.accumulator = 0;
    this.input.inject(null);
    this.camRig.setMode(this.save.data.settings.view);
    this.camRig.snap(this.skier.pos, this.skier.vel);
    this.hud.setPark(this.park.name);
    this.hud.message(this.park.name, 'Drop in!');
    this.setState('playing');
  }

  // ------------------------------------------------------------ state
  private setState(s: GameState): void {
    this.state = s;
    this.input.enabled = s === 'playing';
    this.hud.show(s === 'playing' || s === 'paused');
    this.touch.setVisible(s === 'playing');
    switch (s) {
      case 'title':
        this.menus.title();
        break;
      case 'parks':
        this.menus.parks();
        break;
      case 'playing':
        this.menus.clear();
        this.accumulator = 0;
        break;
      case 'paused':
        this.menus.pause();
        break;
      case 'freecam':
        this.menus.freecam();
        break;
      default:
        break;
    }
  }

  private openSubmenu(kind: 'settings' | 'controls' | 'locker' | 'credits', from: 'title' | 'pause'): void {
    this.submenuReturn = from === 'pause' ? 'paused' : 'title';
    this.state = 'submenu';
    this.lockerOpen = kind === 'locker';
    if (kind === 'settings') this.menus.settings();
    else if (kind === 'locker') this.menus.locker();
    else if (kind === 'credits') this.menus.credits();
    else this.menus.controls();
  }

  private closeSubmenu(): void {
    this.lockerOpen = false;
    if (this.state === 'submenu') this.setState(this.submenuReturn);
    else if (this.state === 'parks') this.setState('title');
  }

  private onEdge(e: InputEdge): void {
    switch (e) {
      case 'pause':
        if (this.state === 'playing') this.setState('paused');
        else if (this.state === 'paused') this.setState('playing');
        else if (this.state === 'submenu') this.closeSubmenu();
        else if (this.state === 'parks') this.setState('title');
        else if (this.state === 'replay') this.replayCommand('exit');
        else if (this.state === 'freecam') this.toggleFreecam();
        break;
      case 'restart':
        if (this.state === 'playing' || this.state === 'paused' || this.state === 'results') this.restartRun();
        break;
      case 'freecam':
        this.toggleFreecam();
        break;
      case 'camera':
        if (this.state === 'replay') this.replayCommand('cam');
        else if (this.state === 'playing') this.toggleView();
        break;
      default:
        break;
    }
  }

  /** C (or the View pill): switch between the chase camera and the first-person visor. */
  private toggleView(): void {
    const view = this.save.data.settings.view === 'pov' ? 'chase' : 'pov';
    this.applySettings({ ...this.save.data.settings, view });
    if (this.state === 'playing') {
      this.camRig.setMode(view);
      if (view === 'chase') this.camRig.snap(this.skier.pos, this.skier.vel);
    }
  }

  private toggleFreecam(): void {
    if (this.state === 'freecam') {
      this.camRig.setMode(this.stateBeforeFree === 'replay' ? this.replayCams[this.replayCamIndex] : this.save.data.settings.view);
      if (this.stateBeforeFree === 'replay' && this.replay) {
        this.state = 'replay';
        this.menus.replayBar(this.replay.duration);
      } else this.setState('playing');
    } else if (this.state === 'playing' || this.state === 'replay' || this.state === 'paused') {
      this.stateBeforeFree = this.state === 'replay' ? 'replay' : 'playing';
      if (this.replay) this.replay.playing = false;
      this.camRig.setMode('free');
      this.setState('freecam');
    }
  }

  private applySettings(s: Settings, persist = true): void {
    const qualityChanged = s.quality !== this.save.data.settings.quality;
    this.save.data.settings = { ...s };
    if (persist) this.save.save();
    this.audio.setMix({ master: s.master, sfx: s.sfx, music: s.music });
    this.rig.setOutfit(s.look.outfit);
    this.rig.setBody(s.look.body);
    this.hud.setUnits(s.units);
    this.hud.setHints('', '');
    if (qualityChanged && this.park) {
      const id = this.park.id;
      this.park = undefined as unknown as ParkDef;
      this.loadPark(id);
    }
  }

  // ------------------------------------------------------------ events
  private onSkierEvent(e: SkierEvent): void {
    this.tricks.onSkierEvent(e, this.skier);
    this.lastEvents.push(e.type);
    if (this.lastEvents.length > 20) this.lastEvents.shift();
    switch (e.type) {
      case 'pop':
        this.audio.pop(e.charge);
        this.camRig.punchFov(2 + e.charge * 3);
        break;
      case 'takeoff':
        break;
      case 'land': {
        // Tiny hops off bumps get a soft touch-down, not a full landing (no shake/spray spam).
        if (e.hop && e.airTime < 0.3 && e.grade !== 'crash') {
          this.lastLanding = `hop air=${e.airTime.toFixed(2)}`;
          this.camRig.addTrauma(Math.min(0.08, e.impact * 0.01));
          break;
        }
        this.audio.land(e.impact, e.grade);
        this.lastLanding = `${e.grade} tilt=${e.tilt.toFixed(0)} yaw=${e.yawErr.toFixed(0)} impact=${e.impact.toFixed(1)} air=${e.airTime.toFixed(2)}`;
        const k = Math.min(1, e.impact / 12);
        this.camRig.addTrauma(e.grade === 'crash' ? 0.7 : 0.12 + k * 0.35);
        this.spray.burst(this.skier.pos, this.skier.vel, Math.round(30 + k * 60), 2 + k * 3);
        if (e.grade !== 'crash' && this.tricks.line.tricks.length === 0 && e.airTime > 0.5) {
          const label = e.grade === 'stomp' ? 'Stomped' : e.grade === 'sketchy' ? 'Sketchy' : 'Clean';
          this.hud.message(label, `${e.airTime.toFixed(1)} s air`, e.grade);
        }
        break;
      }
      case 'crash':
        this.crashes += 1;
        this.audio.crash();
        this.camRig.addTrauma(0.8);
        this.spray.burst(this.skier.pos, this.skier.vel, 70, 4);
        this.recorder.label('Crash', 0);
        this.hud.message('Crash', e.reason, 'crash');
        break;
      case 'railOn':
        this.audio.railOn();
        this.camRig.addTrauma(0.1);
        break;
      case 'finish':
        this.finishRun();
        break;
      default:
        break;
    }
  }

  private onTrickEvent(e: TrickEvent): void {
    if (e.type === 'trick') {
      this.hud.trick(e.trick, e.line, e.repeats);
      this.audio.trick(e.trick.points, e.line - 1);
      this.recorder.label(e.trick.name, e.trick.points);
    } else if (e.type === 'banked') {
      this.audio.banked(e.points);
      if (e.tricks > 1) this.hud.message(`Line banked ×${e.multiplier.toFixed(1)}`, `+${e.points.toLocaleString('en-US')}`, 'stomp');
    } else if (e.type === 'lineLost' && e.points > 0) {
      this.audio.lineLost();
    }
  }

  private finishRun(): void {
    if (this.state !== 'playing') return;
    this.tricks.finishRun();
    const score = this.tricks.total;
    const best = this.tricks.bestTrick?.name ?? '';
    const result = this.save.submitRun(this.park, score, best);
    this.lastReplay = this.recorder.finish(this.park.id, score);
    if (result.pb) this.save.saveReplay(this.lastReplay);
    if (result.newMedal) this.audio.medal(result.medal);
    this.state = 'results';
    this.input.enabled = false;
    this.hud.show(false);
    this.touch.setVisible(false);
    this.menus.results({
      park: this.park,
      score,
      bestTrick: best,
      tricks: this.recorder.finish(this.park.id, score).labels.filter((l) => l.points > 0).length,
      medal: result.medal,
      pb: result.pb,
      newMedal: result.newMedal,
      unlocked: result.unlocked,
      time: this.runTime,
      crashes: this.crashes,
    });
  }

  // ------------------------------------------------------------ replay
  private watchSaved(id: string): void {
    const data = this.save.loadReplay(id);
    if (!data) {
      this.menus.toast('No saved replay yet');
      return;
    }
    this.loadPark(id);
    this.startReplay(data);
  }

  private startReplay(data: ReplayData): void {
    if (data.parkId !== this.park.id) this.loadPark(data.parkId);
    this.replay = new ReplayPlayer(data);
    this.replay.seek(0);
    this.replayCamIndex = 0;
    this.camRig.setMode('chase');
    this.camRig.snap(this.replay.sample.pos, this.replay.sample.vel);
    this.trails.clear();
    this.state = 'replay';
    this.input.enabled = false;
    this.hud.show(false);
    this.menus.replayBar(this.replay.duration);
  }

  private replayCommand(cmd: 'toggle' | 'seek' | 'speed' | 'cam' | 'exit', value?: number | string): void {
    const r = this.replay;
    if (!r) return;
    switch (cmd) {
      case 'toggle':
        if (!r.playing && r.time >= r.duration) r.seek(0);
        r.playing = !r.playing;
        break;
      case 'seek':
        r.seek(Number(value));
        this.trails.clear();
        break;
      case 'speed':
        r.speed = Number(value);
        break;
      case 'cam':
        this.replayCamIndex = (this.replayCamIndex + 1) % this.replayCams.length;
        this.camRig.setMode(this.replayCams[this.replayCamIndex]);
        break;
      case 'exit':
        this.replay = null;
        this.camRig.setMode('chase');
        this.setState('parks');
        break;
    }
  }

  // ------------------------------------------------------------ loop
  private update(delta: number): void {
    const t0 = performance.now();
    this.frame += 1;
    resizeRenderer(this.renderer, this.camera, this.save.data.settings.quality === 'high' ? 1.5 : 1);
    this.spray.setPixelScale(this.canvas.height);
    if (this.pausedForScreenshot) return;

    if (this.state === 'playing' && !this.manualClock) {
      this.accumulator += Math.min(delta, 0.1);
      while (this.accumulator >= SIM_DT) {
        this.simStep(SIM_DT);
        this.accumulator -= SIM_DT;
      }
      this.alpha = this.accumulator / SIM_DT;
    }
    this.frameVisuals(delta);
    const ms = performance.now() - t0;
    this.stats.frameMs += (ms - this.stats.frameMs) * 0.05;
    this.stats.fps += (1 / Math.max(delta, 1e-3) - this.stats.fps) * 0.05;
  }

  private simStep(dt: number): void {
    this.input.sample(dt, this.intents);
    this.skier.step(dt, this.intents);
    this.tricks.update(dt, this.skier, this.intents);
    this.runTime += dt;
    const g = this.currentGrab();
    this.recorder.record(dt, {
      pos: this.skier.pos,
      quat: this.skier.quat,
      vel: this.skier.vel,
      crouch: this.skier.crouch,
      edge: this.skier.edge,
      squash: this.skier.landingSquash,
      tuck: this.skier.tuck,
      brake: this.skier.brake,
      skid: this.skier.skid,
      grab: g,
      mode: this.skier.mode,
    });
  }

  private currentGrab(): RigPose['grab'] {
    const i = this.intents;
    if (this.skier.mode !== 'air') return 'none';
    return i.grabJapan ? 'Japan' : i.grabTail ? 'Tail' : i.grabMute ? 'Mute' : 'none';
  }

  private frameVisuals(delta: number): void {
    let pos: THREE.Vector3;
    let vel: THREE.Vector3;
    let mode: string;
    let pose: RigPose;
    const time = performance.now() / 1000;

    if (this.state === 'replay' && this.replay) {
      this.replay.update(delta);
      const s = this.replay.sample;
      pos = this.renderPos.copy(s.pos);
      this.renderQuat.copy(s.quat);
      vel = s.vel;
      mode = s.mode;
      pose = { crouch: s.crouch, edge: s.edge, squash: s.squash, grab: s.grab, air: mode === 'air', crash: mode === 'crash', tuck: s.tuck, brake: s.brake, time, railSlide: mode === 'rail' };
      this.emitSnow(delta, pos, vel, mode, s.skid, s.edge);
      const label = this.replay.currentLabel();
      this.menus.updateReplay(this.replay.time, this.replay.playing, label ? `${label.text}${label.points ? `  +${label.points.toLocaleString('en-US')}` : ''}` : '', this.replayCams[this.replayCamIndex]);
    } else if (this.state === 'title' || this.state === 'parks' || (this.state === 'submenu' && this.submenuReturn === 'title')) {
      // Attract mode: slow orbit around the first kicker with the rider posed at the drop-in.
      this.titleTime += delta;
      pos = this.renderPos.copy(this.skier.pos);
      this.renderQuat.copy(this.skier.quat);
      vel = _v2.set(0, 0, 0);
      mode = 'ground';
      pose = { crouch: 0.1, edge: 0, squash: 0, grab: 'none', air: false, crash: false, tuck: 0, brake: 0, time, railSlide: false };
      if (this.lockerOpen) {
        // Locker: slow turntable close-up, rider framed right of the panel.
        const a = 0.35 + Math.sin(this.titleTime * 0.35) * 0.6;
        const p = this.skier.pos;
        this.camera.position.set(p.x + Math.sin(a) * 3.4, p.y + 1.25, p.z + Math.cos(a) * 3.4);
        _v.set(p.x, p.y + 0.85, p.z);
        this.camera.lookAt(_v);
        this.camera.translateX(-0.75);
      } else {
        const k = this.terrain.kickers[0];
        const focus = _v.set(k ? k.cx : 0, 0, k ? k.z0 + k.rampLen : 60);
        focus.y = this.terrain.height(focus.x, focus.z);
        // Slow sweep from the landing, looking back up at the lip and the sky.
        const a = Math.sin(this.titleTime * 0.08) * 0.55;
        const cx = focus.x + Math.sin(a) * 30;
        const cz = focus.z + Math.cos(a) * 30;
        this.camera.position.set(cx, this.terrain.height(cx, cz) + 3.2, cz);
        this.camera.lookAt(focus.x, focus.y + 6, focus.z - 10);
      }
      if (Math.abs(this.camera.fov - 55) > 0.1) {
        this.camera.fov = 55;
        this.camera.updateProjectionMatrix();
      }
    } else {
      const sk = this.skier;
      pos = this.renderPos.lerpVectors(sk.prevPos, sk.pos, this.alpha);
      this.renderQuat.slerpQuaternions(sk.prevQuat, sk.quat, this.alpha);
      vel = sk.vel;
      mode = sk.mode;
      pose = {
        crouch: sk.crouch,
        edge: sk.edge,
        squash: sk.landingSquash,
        grab: this.currentGrab(),
        air: mode === 'air',
        crash: mode === 'crash',
        tuck: sk.tuck,
        brake: sk.brake,
        time,
        railSlide: mode === 'rail',
      };
      if (this.state === 'playing') this.emitSnow(delta, pos, vel, mode, sk.skid, sk.edge);
    }

    this.rig.root.position.copy(pos);
    this.rig.root.quaternion.copy(this.renderQuat);
    const pov = this.camRig?.mode === 'pov' && (this.state === 'playing' || this.state === 'replay' || this.state === 'paused');
    this.rig.setFirstPerson(pov);
    this.hud.setVisor(pov && this.state !== 'replay');
    if (pov) this.camRig.setPovBody(this.renderQuat, pose.crouch);
    this.rig.update(pose, this.state === 'playing' || this.state === 'replay' ? delta : delta * 0.5);

    if (this.state === 'playing' || this.state === 'replay' || this.state === 'freecam' || this.state === 'paused' || this.state === 'results') {
      if (this.state !== 'paused') this.camRig.update(delta, pos, vel, mode === 'air');
    }
    if (pov) {
      this.camera.updateMatrixWorld();
      this.hud.updateVisor(this.camera, mode === 'air' ? this.skier.airTime : 0);
    }

    // Shadow camera follows the rider (a little ahead), snapped to its texel grid so shadow
    // edges stay put instead of crawling and flickering as the rider moves.
    const dir = this.sun.userData.dir as THREE.Vector3;
    const focus = _focus.copy(this.state === 'title' || this.state === 'parks' ? this.camera.position : pos);
    if (this.state === 'playing') focus.addScaledVector(vel, 0.35);
    _lx.crossVectors(_up, dir).normalize();
    _ly.crossVectors(dir, _lx);
    const texel = (2 * this.shadowExt) / this.shadowSize;
    const fx = focus.dot(_lx);
    const fy = focus.dot(_ly);
    focus.addScaledVector(_lx, Math.round(fx / texel) * texel - fx).addScaledVector(_ly, Math.round(fy / texel) * texel - fy);
    this.sun.position.copy(focus).addScaledVector(dir, 100);
    this.sun.target.position.copy(focus);
    this.post?.setSpeed(Math.min(1, Math.max(0, (vel.length() - 15) / 20)));

    this.spray.update(this.state === 'paused' || this.state === 'freecam' ? 0 : delta);

    this.audio.updateContinuous({
      speed: vel.length(),
      mode: this.state === 'playing' || this.state === 'replay' ? mode : 'none',
      skid: this.state === 'replay' ? (this.replay?.sample.skid ?? 0) : this.skier.skid,
      edge: pose.edge,
      paused: !(this.state === 'playing' || (this.state === 'replay' && this.replay?.playing)),
    });
    this.audio.tick(delta);

    if (this.state === 'playing' || this.state === 'paused') this.updateHud(delta);
  }

  private emitSnow(dt: number, pos: THREE.Vector3, vel: THREE.Vector3, mode: string, skid: number, edge: number): void {
    const onSnow = mode === 'ground';
    // Trails.
    _q.copy(this.renderQuat);
    _side.set(1, 0, 0).applyQuaternion(_q);
    for (const s of [0, 1] as const) {
      const off = s === 0 ? 0.13 : -0.13;
      _v.copy(pos).addScaledVector(_side, off);
      this.trails.add(s, _v, _side, 0.055, onSnow && vel.lengthSq() > 1);
    }
    if (!onSnow) return;
    const speed = vel.length();
    const intensity = Math.min(1, skid / 7) + Math.abs(edge) * Math.min(1, speed / 20) * 0.35 + Math.min(1, speed / 30) * 0.08;
    this.sprayAcc += dt * intensity * 260;
    while (this.sprayAcc > 1) {
      this.sprayAcc -= 1;
      // Spray kicks out from the downhill edge, opposite the turn.
      const lat = edge >= 0 ? -1 : 1;
      const tail = _v.copy(pos).addScaledVector(_side, lat * 0.2);
      tail.addScaledVector(vel, -0.02);
      const side = 1.5 + Math.min(4, skid * 0.6);
      this.spray.emit(tail.x, tail.y + 0.05, tail.z, vel.x * 0.45 + _side.x * lat * side, 0.9 + skid * 0.25, vel.z * 0.45 + _side.z * lat * side, 1.2, 0.1 + Math.min(0.16, skid * 0.02), 0.7);
    }
  }

  private updateHud(dt: number): void {
    const next = this.park.medals.find((m) => m > this.tricks.total);
    const names = ['Bronze', 'Silver', 'Gold'];
    const nextLabel = next ? `${names[this.park.medals.indexOf(next)]} at ${next.toLocaleString('en-US')}` : 'Gold secured';
    this.hud.update(dt, {
      score: this.tricks.total,
      pending: this.tricks.line.pending,
      lineCount: this.tricks.line.tricks.length,
      speed: this.skier.speed,
      progress: this.skier.progress,
      charge: this.skier.charge / 0.55,
      live: this.tricks.liveLabel(this.skier),
      nextMedal: nextLabel,
      time: this.runTime,
      x: this.skier.pos.x,
      z: this.skier.pos.z,
      altitude: this.altitudeBase + this.skier.pos.y,
      metresLeft: this.terrain.finishZ - this.skier.pos.z,
    });
    if (this.save.data.settings.hints && !document.body.classList.contains('touch')) {
      const m = this.skier.mode;
      const key = m === 'air' ? 'air' : m === 'rail' ? 'rail' : 'ground';
      const html =
        m === 'air'
          ? '<kbd>A</kbd><kbd>D</kbd>spin · <kbd>W</kbd><kbd>S</kbd>flip · +<kbd>S</kbd> = cork · <kbd>Shift</kbd><kbd>Q</kbd><kbd>E</kbd>grab · release to land'
          : m === 'rail'
            ? '<kbd>A</kbd><kbd>D</kbd>rotate slide · <kbd>Space</kbd>pop off'
            : '<kbd>A</kbd><kbd>D</kbd>carve · <kbd>W</kbd>tuck · <kbd>S</kbd>brake · hold <kbd>Space</kbd> before the lip, release to pop';
      this.hud.setHints(key, html);
    } else this.hud.setHints('none', '');
  }

  private render(): void {
    updateTerrainLod(this.terrainGroup, this.camera.position, this.save.data.settings.quality === 'high' ? 85 : 65);
    this.renderer.info.reset();
    if (this.post) {
      const size = this.renderer.getSize(_size);
      const dpr = this.renderer.getPixelRatio();
      if (size.x !== this.postW || size.y !== this.postH || dpr !== this.postDpr) {
        this.post.setSize(size.x, size.y, dpr);
        this.postW = size.x;
        this.postH = size.y;
        this.postDpr = dpr;
      }
      this.post.render();
    } else this.renderer.render(this.scene, this.camera);
  }
  private postW = 0;
  private postH = 0;
  private postDpr = 0;

  // ------------------------------------------------------------ testing
  private installTestHooks(): void {
    const textState = () => {
      const s = this.skier;
      return JSON.stringify({
        state: this.state,
        park: this.park.id,
        coords: 'x right-ish, y up, z downhill (metres)',
        skier: {
          mode: s.mode,
          pos: [+s.pos.x.toFixed(2), +s.pos.y.toFixed(2), +s.pos.z.toFixed(2)],
          vel: [+s.vel.x.toFixed(2), +s.vel.y.toFixed(2), +s.vel.z.toFixed(2)],
          speedKmh: Math.round(s.speed * 3.6),
          heading: +s.heading.toFixed(3),
          airTime: +s.airTime.toFixed(2),
          switch: s.switchStance,
          onRail: s.rail?.def.label ?? null,
          heightAboveSnow: +(s.pos.y - this.terrain.height(s.pos.x, s.pos.z)).toFixed(2),
        },
        score: this.tricks.total,
        line: { tricks: this.tricks.line.tricks.map((t) => `${t.name} (${t.points})`), pending: Math.round(this.tricks.line.pending) },
        bestTrick: this.tricks.bestTrick?.name ?? null,
        crashes: this.crashes,
        runTime: +this.runTime.toFixed(2),
        events: this.lastEvents.slice(-8),
        lastLanding: this.lastLanding,
        nextFeature: this.nextFeature(),
      });
    };
    const w = window as unknown as Record<string, unknown>;
    w.render_game_to_text = textState;
    // `render: false` simulates without drawing (scripted runs draw once at the end; this keeps
    // GPU-less CI runners, which render in software, fast).
    w.advanceTime = (ms: number, render = true) => {
      const steps = Math.max(1, Math.round(ms / (SIM_DT * 1000)));
      for (let i = 0; i < steps; i += 1) {
        if (this.state === 'playing') this.simStep(SIM_DT);
        this.frameVisuals(SIM_DT);
      }
      this.alpha = 1;
      if (render) this.render();
    };
    w.__CORKNEVEN__ = {
      start: (parkId: string) => {
        this.audio.unlock();
        this.startPark(parkId);
      },
      inject: (i: Partial<Intents> | null) => this.input.inject(i),
      setManualClock: (on: boolean) => {
        this.manualClock = on;
      },
      teleport: (z: number, x?: number, speed = 12) => {
        const sk = this.skier;
        const px = x ?? this.terrain.centerX(z);
        sk.pos.set(px, this.terrain.height(px, z), z);
        sk.vel.set(0, 0, speed);
        sk.heading = 0;
        sk.mode = 'ground';
        sk.prevPos.copy(sk.pos);
        this.camRig.snap(sk.pos, sk.vel);
      },
      rig: () => this.rig,
      /** Dev photo: free camera at an offset (in rider heading frame) looking at the rider. */
      viewFrom: (side: number, up: number, back: number) => {
        const sk = this.skier;
        const h = sk.heading;
        const pos = new THREE.Vector3(Math.cos(h) * side - Math.sin(h) * back, up, -Math.sin(h) * side - Math.cos(h) * back).add(sk.pos);
        this.camRig.placeFree(pos, sk.pos.clone().setY(sk.pos.y + 0.9));
      },
      camera: () => this.camera,
      scene: () => this.scene,
      renderFrame: () => this.render(),
      sun: () => this.sun,
      heightAt: (x: number, z: number) => this.terrain.height(x, z),
      centerX: (z: number) => this.terrain.centerX(z),
      kickers: () => this.terrain.kickers.map((k) => ({ label: k.def.label, x: k.cx, z: k.z0, lipZ: k.z0 + k.rampLen, deckEnd: k.deckEnd })),
      rails: () => this.terrain.rails.map((r) => ({ label: r.def.label, x: r.baseCx, z: r.def.z, rampStart: r.rampStart, kind: r.def.kind })),
      state: () => this.state,
      unlockAll: () => {
        for (const p of PARKS) this.save.data.parks[p.id] = { best: p.medals[2], medal: 3, bestTrick: '', runs: 1 };
        this.save.save();
      },
      perf: () => ({ ...this.stats, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles }),
      freecam: () => this.toggleFreecam(),
      replay: () => this.lastReplay && this.startReplay(this.lastReplay),
      finish: () => this.finishRun(),
    };
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
      },
      setState: (name: string) => {
        if (name === 'title') this.setState('title');
        else if (name === 'active-play') this.startPark(this.park.id);
        else if (name === 'parks') this.setState('parks');
        else throw new Error(`Unknown test state: ${name}`);
        this.render();
        return { state: name };
      },
      setPausedForScreenshot: (p: boolean) => {
        this.pausedForScreenshot = p;
      },
      setReducedMotion: () => {
        this.render();
      },
      hideDebugUi: () => undefined,
    };
    installDevProbe();
    const publish = () => {
      const info = this.renderer.info;
      window.__THREE_GAME_DIAGNOSTICS__ = {
        frame: this.frame,
        elapsed: this.runTime,
        score: this.tricks.total,
        targetScore: this.park.medals[0],
        complete: this.state === 'results',
        player: { position: { x: this.skier.pos.x, y: this.skier.pos.y, z: this.skier.pos.z }, speed: this.skier.speed },
        renderer: { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures },
        canvas: {
          clientWidth: this.canvas.clientWidth,
          clientHeight: this.canvas.clientHeight,
          width: this.canvas.width,
          height: this.canvas.height,
          dpr: this.renderer.getPixelRatio(),
        },
      };
      requestAnimationFrame(publish);
    };
    publish();
  }

  private nextFeature(): string | null {
    const z = this.skier.pos.z;
    let best: { d: number; label: string } | null = null;
    for (const k of this.terrain.kickers) {
      const d = k.z0 - z;
      if (d > -5 && (!best || d < best.d)) best = { d, label: `${k.def.label} at z=${k.z0.toFixed(0)} x=${k.cx.toFixed(1)}` };
    }
    for (const r of this.terrain.rails) {
      const d = r.def.z - z;
      if (d > -5 && (!best || d < best.d)) best = { d, label: `${r.def.label} at z=${r.def.z.toFixed(0)} x=${r.baseCx.toFixed(1)}` };
    }
    return best?.label ?? null;
  }
}
