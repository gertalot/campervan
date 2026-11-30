export function mountPositionSlider(row: HTMLElement, label: HTMLLabelElement, input: HTMLInputElement) {
  const output = document.createElement('output');
  output.htmlFor = input.id;
  output.id = `${input.id}-value`;
  label.htmlFor = input.id;
  row.classList.add('parameter-row', 'position-row');
  row.append(label, output, input);
  return output;
}
