//@ts-check
import { describe, it } from 'mocha'
import { expect } from 'chai'
import { oneAtATime, pickGuide } from '../ts-compiled-for-tests/guideXdc.js'

const bytes = text => new TextEncoder().encode(text)
const bundled = bytes('the bundled guide')
const other = bytes('another app, size') // the bundle's size, other bytes
const candidate = (id, data) => ({
  id,
  size: data.length,
  bytes: async () => data,
})

describe('/shared/guideXdc', () => {
  it('none in a chat with no apps', async () => {
    expect(await pickGuide([], bundled)).to.equal(null)
  })
  it('none when no file is the bundle', async () => {
    expect(other.length).to.equal(bundled.length)
    const candidates = [candidate(4, other), candidate(9, bytes('short'))]
    expect(await pickGuide(candidates, bundled)).to.equal(null)
  })
  it('the newest of two guides', async () => {
    // oldest first, as the core lists a chat's media
    const candidates = [
      candidate(4, bundled),
      candidate(7, other),
      candidate(9, bytes('the bundled guide')),
    ]
    expect(await pickGuide(candidates, bundled)).to.equal(9)
  })
  it('a newer app of the same size is not the guide', async () => {
    const candidates = [candidate(4, bundled), candidate(9, other)]
    expect(await pickGuide(candidates, bundled)).to.equal(4)
  })
  it('a file that cannot be read is not the guide', async () => {
    const unreadable = { id: 9, size: bundled.length, bytes: async () => null }
    expect(
      await pickGuide([candidate(4, bundled), unreadable], bundled)
    ).to.equal(4)
  })
  it('bytes of another size are never read', async () => {
    let reads = 0
    const big = {
      id: 9,
      size: bundled.length + 1,
      bytes: async () => {
        reads++
        return null
      },
    }
    expect(await pickGuide([big], bundled)).to.equal(null)
    expect(reads).to.equal(0)
  })
})

describe('/shared/guideXdc oneAtATime', () => {
  const tick = () => new Promise(resolve => setTimeout(resolve, 5))
  // a task that says when it starts and ends, with time between the two
  const task = (log, name, result) => async () => {
    log.push(name + ' starts')
    await tick()
    log.push(name + ' ends')
    if (result instanceof Error) {
      throw result
    }
    return result
  }

  it('two tasks of one key run one after the other', async () => {
    const queue = new Map()
    const log = []
    const results = await Promise.all([
      oneAtATime(queue, 'chat 1', task(log, 'a', 1)),
      oneAtATime(queue, 'chat 1', task(log, 'b', 2)),
    ])
    expect(results).to.deep.equal([1, 2])
    expect(log).to.deep.equal(['a starts', 'a ends', 'b starts', 'b ends'])
  })
  it('tasks of two keys do not wait for each other', async () => {
    const queue = new Map()
    const log = []
    await Promise.all([
      oneAtATime(queue, 'chat 1', task(log, 'a', 1)),
      oneAtATime(queue, 'chat 2', task(log, 'b', 2)),
    ])
    expect(log.slice(0, 2)).to.deep.equal(['a starts', 'b starts'])
  })
  it('a task that fails does not block the next', async () => {
    const queue = new Map()
    const log = []
    const failed = oneAtATime(queue, 'chat 1', task(log, 'a', new Error('no')))
    const next = oneAtATime(queue, 'chat 1', task(log, 'b', 2))
    let caught = null
    await failed.catch(err => (caught = err))
    expect(caught).to.be.an('error')
    expect(await next).to.equal(2)
    expect(log).to.deep.equal(['a starts', 'a ends', 'b starts', 'b ends'])
  })
  it('the queue is empty once the last task has ended', async () => {
    const queue = new Map()
    await oneAtATime(queue, 'chat 1', task([], 'a', 1))
    await tick()
    expect(queue.size).to.equal(0)
  })
})
