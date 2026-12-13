export default function Icon({name}) {
  return <svg className="icon" aria-hidden="true"><use href={'/icons.svg#icon-' + name} /></svg>;
}
