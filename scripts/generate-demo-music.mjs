import { mkdir, writeFile } from "node:fs/promises";

// Original procedural composition, dedicated to CC0. No recordings or samples.
const rate = 44100;
const beat = 0.75;
const duration = 26;
const samples = new Float64Array(rate * duration);
const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);
function note(midi, start, length, gain) {
  const hz = frequency(midi);
  for (let i = 0; i < Math.min(length * rate, samples.length - Math.floor(start * rate)); i++) {
    const time = i / rate;
    const envelope = (1 - Math.exp(-time * 65)) * Math.exp(-time * 2.2) * Math.min(1, (length - time) / 0.15);
    const tone = Math.sin(2 * Math.PI * hz * time)
      + 0.24 * Math.sin(2 * Math.PI * hz * 2 * time) * Math.exp(-time * 2)
      + 0.06 * Math.sin(2 * Math.PI * hz * 3 * time);
    samples[Math.floor(start * rate) + i] += tone * envelope * gain;
  }
}
const chords = [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 57, 62]];
const melody = [[76, 79, 74, 71], [72, 76, 79, 76], [77, 76, 72, 69], [74, 69, 71, 74],
  [79, 83, 81, 76], [79, 76, 72, 71], [72, 77, 76, 72], [74, 71, 67, 72]];
for (let bar = 0; bar < 8; bar++) {
  const chord = chords[bar % chords.length];
  for (let step = 0; step < 8; step++) {
    note(chord[[0, 1, 2, 3, 2, 1, 3, 2][step]], bar * 4 * beat + step * beat / 2, 2, 0.1);
  }
  melody[bar].forEach((pitch, index) => note(pitch, bar * 4 * beat + index * beat, 1.8, 0.085));
}
const wet = new Float64Array(samples);
for (const [delay, gain] of [[0.113, 0.17], [0.227, 0.1], [0.359, 0.06]]) {
  const offset = Math.floor(delay * rate);
  for (let i = offset; i < samples.length; i++) wet[i] += samples[i - offset] * gain;
}
const buffer = Buffer.alloc(44 + samples.length * 2);
buffer.write("RIFF", 0); buffer.writeUInt32LE(buffer.length - 8, 4);
buffer.write("WAVEfmt ", 8); buffer.writeUInt32LE(16, 16);
buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28);
buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
buffer.write("data", 36); buffer.writeUInt32LE(samples.length * 2, 40);
for (let i = 0; i < wet.length; i++) {
  const fade = Math.min(1, i / (rate * 0.1), (wet.length - 1 - i) / (rate * 2));
  buffer.writeInt16LE(Math.round(Math.tanh(wet[i]) * fade * 28000), 44 + i * 2);
}
const directory = new URL("../public/music/demo/", import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL("ngay-chung-doi.wav", directory), buffer);
console.log(`Generated original ${duration}s PCM WAV (${buffer.length} bytes).`);
