// Metres in the world frame. Shared by collision, furnishing placement and lightmap generation.
export const footprint = {
  terraceLeft: { x: -8.7, z: -6.66, halfX: .95, halfZ: .83, height: 2.8 },
  terraceRight: { x: 8.6, z: -6.58, halfX: .95, halfZ: .92, height: 3.1 },
  sofa: { x: -8.68, z: -.25, halfX: .79, halfZ: 2.38, height: 1.23 },
  table: { x: -6.45, z: -.05, halfX: .65, halfZ: 1.07, height: .64 },
  side: { x: -8.71, z: 2.68, halfX: .46, halfZ: .46, height: 1.02 },
  windowSeat: { x: 8.95, z: -1.05, halfX: .69, halfZ: 3.5, height: .88 },
  rightTree: { x: 8.39, z: 4.53, halfX: 1.08, halfZ: 1, height: 3.4 },
  archiveLeft: { x: -5.72, z: 7.48, halfX: 2.5, halfZ: .57, height: 4.7 },
  archiveRight: { x: 5.72, z: 7.48, halfX: 2.5, halfZ: .57, height: 4.7 },
  muralLeft: { x: -9.77, z: 0, halfX: .23, halfZ: 8, height: 5.4 },
  muralRight: { x: 9.802, z: 0, halfX: .198, halfZ: 8, height: 5.4 },
  facade: { x: 0, z: 7.71, halfX: 10, halfZ: .29, height: 5.4 },
}

// Elevated objects on the console and the slender window frame only affect clearance.
export const clearances = [
  { x: 8.95, z: -3.28, halfX: .44, halfZ: .74, height: 1.95 },
  { x: 8.95, z: 1.69, halfX: .35, halfZ: .45, height: 1.71 },
  { x: 9.07, z: .45, halfX: .3, halfZ: .39, height: 1.14 },
  { x: 0, z: -7.90, halfX: 10, halfZ: .1, height: 5.4 },
]
