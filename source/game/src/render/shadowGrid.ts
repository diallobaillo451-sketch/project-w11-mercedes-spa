import { Vector3, type DirectionalLight } from 'three'

const right = new Vector3(), up = new Vector3()

/** Snap the two projected coordinates only. Changing elevation on a hill moves
 * both coordinates, even when world X/Z stay on the same grid square. */
export function followSun(light: DirectionalLight, direction: Vector3, focus: Vector3) {
  const { camera, mapSize } = light.shadow
  const dx = (camera.right - camera.left) / mapSize.x
  const dy = (camera.top - camera.bottom) / mapSize.y
  const target = light.target.position.copy(focus)
  right.crossVectors(camera.up, direction)
  if (right.lengthSq() > 1e-10 && dx > 0 && dy > 0) {
    right.normalize()
    up.crossVectors(direction, right).normalize()
    const x = focus.dot(right), y = focus.dot(up)
    target.addScaledVector(right, Math.round(x / dx) * dx - x)
    target.addScaledVector(up, Math.round(y / dy) * dy - y)
  }
  light.position.copy(target).addScaledVector(direction, 150)
  light.target.updateMatrixWorld()
}
