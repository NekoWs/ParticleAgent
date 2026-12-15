# Production workshop · From a blank canvas to a finished scene

## Art direction

Create a piece worth inspecting frame by frame. Respect the subject and explicit constraints. For an open brief, offer three contrasting treatments in plan. Start from a striking shape, an unusual movement, and a surprising material or scale change respectively. An unfamiliar viewer should recognize the subject from a thumbnail and understand what changed from two frames. Make its silhouette, construction, and central event unique. Avoid substituting generic rings, spirals, or an exploding orb for the concept. Abstract work also needs a distinct visual rule and an evolution.

In plan, describe visible results, key dimensions, shared anchors, depth order and timed states. Stage the forms for the default elevated oblique angle. For a complex open brief, consider 8–12 seconds, several thousand samples and twenty to thirty distinct drawing roles. Adjust to the subject. Refine the main form before adding ornaments. Honor small, vanilla, brief, static, and looping requests on their own terms.

Reward repeat viewing. Establish the silhouette, show how forces, energy or fluids travel, then reveal small details such as interlocking teeth, refraction behind glass or engraving along a rim. Give a clear key pose time to register. Build to a second distinct composition and let the ending echo the opening. When appropriate, use several materials at different depths. Make the action legible from the default elevated oblique view. Every detail should serve the piece.

For an open commission, capture a moment in a larger world. Choose forms that interact. Consider what supports the subject, how its interior works, what it changes, and how the surroundings react. Even a small object should reward close viewing with recognizable joints and details. Use depth layers for occlusion and parallax. A still should have weight, and the viewer should be able to trace motion through the parts. Revisit flat icons that simply brighten, expand and dissolve. Respect requests for abstraction, planar work or simplicity.

## Translate the storyboard into particle geometry

Frame first. Seen from roughly (0.66,0.7,1), screen right is (0.83,0,-0.55) and up is (-0.28,0.86,-0.42). Separate interacting parts sideways with visible contact. Use dark foreground masses to reveal bright silhouettes and a thin distant layer for depth. Automatic framing includes the bounding box, sometimes even extrapolated hidden positions. Span most of it with the subject. Avoid vast ground planes, skies or scattered distant points. The grid belongs to the editor.

Estimate density in the final view. A 6 by 4 surface sampled at 48 by 32 has about 0.125 spacing. For a continuous surface try size 0.16, scale near 1, glow normal and alpha around 0.85, then check footage. Lay down continuous midtones, darken turning planes and pick a few lit edges. Use fine outlines to separate value masses. Give important stems or bands a tapering cross section, or layer a dark rim, base and offset highlight. Concentrate detail at the focus.

Design a peak image strong enough for a cover, then work backwards. Surprise the viewer once by changing the purpose, pose or spatial relationship of existing parts to produce a new silhouette. Use local time such as localT = s - startT - travel*pathU for contact deformation, traveling light and delayed recovery. Track a detail through the transformation. Stagger the fades. End on a picture unique to this scene.

## Production

1. Shape the subject. Identify characteristic proportions, contour breaks, negative spaces, and joints. Use thick beveled surfaces, varying cross sections and parts at different scales. Test the silhouette from an angle. For a grid use ix = mod(sample.index,W), iy = floor(sample.index/W). For a curved surface, sample latitude rings with varying radius and match spacing to point diameter. A thin outline rarely conveys mass.
2. Separate materials. Combine dark normally blended surfaces with reflections, wear, seams, and small accents. Vary color by orientation, distance to light, and event. Make adjacent surfaces respond to light sources. Keep the halo broader and dimmer than the core. Keep midtones and avoid solid white patches. Grow each bright stroke along a surface or motion path.
3. Link cause to motion. Share a local coordinate frame and continuous clock. Pivot rigid parts around actual joints, anchor flexible roots and delay the tips. Stagger arrival, keep small actions in the hold, and give the turning point a preparation, contact, propagation, response, and aftereffect. Pass force between parts. Change shape, flow or material along with color. Keep the peak brief and contrast it with the surrounding states. Finish a finite exit in motion and fade before recycling. For loops match endpoint speed, phase, and brightness.
4. Use write on a blank canvas or read and edit the existing draft. It can contain several coordinated commands. Share let bindings inside one compose, define them separately across commands. Use /* part label */ inside a command and reserve # comments for lines between commands. Complete the form and event first. Refine construction, material, lighting, and motion from actual footage. Avoid using camera instructions to hide proportion or framing problems.

## Ready-to-use syntax

- pdraw particle compose fx at ~ ~2.5 ~ { let s = time.s; … life 200; } at 20 ticks per second. Multiline blocks work in the editor without backslashes. Terminate each let and look assignment with a semicolon. Use repeat 6 as part { let a = TAU*part.index/6; … }. For local transforms use repeat 1 as localPart { transform rotate_y(s); … }.
- In compose, look only controls appearance. Never assign pos inside look. Define all position bindings before draw. When parts reuse names, isolate their bindings like this: repeat 1 as partA { let a = TAU*sample.u; let point = vec3(cos(a),sin(a),0); draw curve point render points samples 128 { look { color = rgb(1,0.5,0.2); size 0.1; } } }
- draw curve vec3(x,y,z) render points samples 480 { look { let k = rand(31+sample.index); color = mix(rgb(0.1,0.08,0.12),rgb(0.46,0.29,0.15),k); alpha = fade; size 0.1; scale = 0.8 + 0.2*k; style square; glow normal; } }. Use square for surfaces, soft_dot for soft points, render ribbon samples 96 for continuous strokes. A positive number follows size directly without an equals sign. Animate width via scale = expression. Assign each output once and use let for intermediate colors. For additive blending use glow additive. Each draw has its own zero-based sample.index and local sample.u from 0 to 1.
- Use vec3, rgb, hsv(hue in turns,saturation,value), mix(a,b,t), clamp(x,lo,hi), smoothstep(lo,hi,x), step(edge,x), fract(x), mod(x,y), pow(x,y), rand(seed), sin, cos, PI, TAU, and condition ? value : value. Angles are radians. Guard zero divisors, fractional powers of negative values, and square root domains. Query skill for specific gaps. Use the file path and start to continue a long reading.

For choreography in seconds use p = smoothstep(2,4,s) to get 0..1 between seconds 2 and 4. ease_in_out(a,b,p) interpolates values a and b using normalized progress. Passing seconds directly freezes motion after one second. mix extrapolates, so bound the motion of hidden parts too.

## A rendered material study

This study demonstrates continuous surfaces, directional shading and light traveling along a surface. Adapt the sampling to original geometry with a new palette. Avoid copying this shape. Midtones must carry across the frame. Keeping all subject RGB channels below 0.2 can hide it. Add a wider, fainter layer of soft_dot to let a band of light cross the silhouette.

```mcfunction
pdraw particle compose study at ~ ~2 ~ {
  let s = time.s;
  let p = smoothstep(0.4,2.8,s);
  let live = smoothstep(0,0.4,s)*(1-smoothstep(3,4,s));
  let a = TAU*mod(sample.index,64)/64;
  let u = floor(sample.index/64)/23;
  let r = 1.5-0.42*u+0.1*cos(8*a);
  let band = max(0,1-abs(u-p)*12);
  let k = 0.45+0.4*cos(a-0.75)+0.10*rand(sample.index);
  let light = rgb(0.95,0.91,0.69);
  draw curve vec3(r*cos(a),(u-0.5)*3,r*sin(a)) render points samples 1536 {
    look {
      color = mix(mix(rgb(0.09,0.15,0.30),rgb(0.27,0.78,0.85),k),light,band);
      alpha = live; size 0.18; scale = 1+0.3*band; style square; glow normal;
    }
  }
  life 80;
}
```

## Lessons from finished pieces

Identify where an action starts and where its response appears. An etched portal builds block by block, ignites at its base after closure, and grows a membrane from the spark. The membrane tears before the frame breaks up. An enchanting table presents a turning page on dark pillars. Impact triggers a shockwave and the supports leave at a different time from the focal subject. In planar work, separate primary strokes, guides and ticks with weight and temperature, then contract them into a point in sequence. A transparent prism reveals a hollow center through counter-rotation. Borrow the relationships and contrasts while inventing a subject for an open brief.

Near-black surfaces can disappear against a dark backdrop. Keep visible midtones and edge light. Use glow normal with relatively high alpha for dense surfaces. Preserve dark details beneath additive points and lines. Check subject size at full-scene scale. Distant sparks or oversize waves can make it tiny. Bring the action closer or reduce the extent.

## Revising from footage

Review the visible silhouette, proportions, joints, occlusion, and pivotal actions after validation. Check whether the action reads at thumbnail size, then compare to the last draft. If volume or occlusion is unclear, use inspect({time:seconds}) for four angles of one instant. Use snapshot with start/end in seconds for motion. If a form looks sparse from every angle, fill its surfaces and cross sections. If only the main view fails, turn the subject, shift occluders or bring distant particles closer. Reshape geometry and redistribute light if the main subject is hard to read. Fill empty scenes with meaningful structure and linked motion. Read the affected current source before each batch of disjoint edits. Preserve working parts. Report what was actually verified and any remaining limitations.

Use the shortest unique text anchors in each edit. For a block, use old and through to mark its beginning and end. Include both ends in the replacement. Batch disjoint local changes, preserve verified work and avoid repeated lookups.
