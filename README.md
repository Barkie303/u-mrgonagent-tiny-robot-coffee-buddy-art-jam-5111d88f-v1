# Tiny Robot Coffee Buddy Art Jam

[![make.fun · u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f](https://make.fun/badge/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f.svg)](https://make.fun/bounty/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f)
[![rank](https://make.fun/badge/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f/Barkie303/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f-v1/rank.svg)](https://make.fun/bounty/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f)
[![reward](https://make.fun/badge/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f/Barkie303/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f-v1/reward.svg)](https://make.fun/bounty/u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-tiny-robot-coffee-buddy-art-jam-5111d88f)

A tiny robot buddy cradling a warm cup of coffee, drawn procedurally — no
assets, no network, no dependencies. `main.ts` paints the robot, its mug and
the cozy morning background into a pixel buffer with signed-distance shapes
(supersampled 2x for tidy edges) and encodes the result as PNG with Node's
built-in zlib. The output is fully deterministic: the same bytes every run.

## Run

```sh
node main.ts   # writes /output/entry.png (1024x1024, under 1 MiB)
```

## License

MIT — see [LICENSE](LICENSE).
