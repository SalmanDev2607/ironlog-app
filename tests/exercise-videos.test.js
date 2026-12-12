const assert = require('node:assert/strict');
const { test } = require('node:test');

const videoModule = import('../js/exercise-videos.js');

test('every built-in exercise has a credited video with a valid ID and distinct variant labels', async () => {
  const { DEFAULT_EXERCISES } = await import('../js/exercises.js');
  const { EXERCISE_VIDEOS, isExerciseVideoId } = await videoModule;
  assert.deepEqual(Object.keys(EXERCISE_VIDEOS).sort(), Object.keys(DEFAULT_EXERCISES).sort());

  for (const [exerciseId, videos] of Object.entries(EXERCISE_VIDEOS)) {
    assert.ok(Array.isArray(videos) && videos.length, exerciseId);
    for (const { id, creator, label } of videos) {
      assert.ok(isExerciseVideoId(id), exerciseId);
      assert.ok(creator?.trim(), exerciseId);
      if (videos.length > 1) assert.ok(label?.trim(), exerciseId);
    }
    assert.equal(new Set(videos.map(video => video.id)).size, videos.length, exerciseId);
    assert.equal(new Set(videos.map(video => video.label)).size, videos.length, exerciseId);
  }
});

test('custom guides accept HTTPS YouTube video links and reject unrelated URLs', async () => {
  const { parseExerciseVideoUrl } = await videoModule;
  const id = 'lWFknlOTbyM';
  for (const url of [
    ` https://www.youtube.com/watch?v=${id}&t=5 `,
    `https://m.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=test`,
    `https://www.youtube.com/shorts/${id}`,
    `https://youtube.com/live/${id}`
  ]) {
    assert.equal(parseExerciseVideoUrl(url), id, url);
  }
  for (const url of [
    id, 'javascript:alert(1)', 'https://www.youtube.com/playlist?list=test', 'https://youtu.be/too-short',
    `http://youtu.be/${id}`, `https://www.youtube.com.example.test/watch?v=${id}`,
    `https://www.youtube.com@example.test/watch?v=${id}`, `https://example.test@youtu.be/${id}`
  ]) {
    assert.equal(parseExerciseVideoUrl(url), null, url);
  }
});
